import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { resolveUserActiveOrg } from "./tenant";
import { OrgRole, SessionUser } from "@/types/exam";
import { getSupabaseAdmin, isSupabaseConfigured } from "./supabase";

export const SESSION_COOKIE_NAME = "lexisforge_session";
const LEGACY_COOKIE_NAME = "mpteaching_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

const userActiveCache = new Map<string, { user: SessionUser; expiresAt: number }>();
const USER_CACHE_TTL_MS = 60_000;

export function invalidateUserCache(userId: string): void {
  userActiveCache.delete(userId);
}

function getJwtSecretKey(): Uint8Array {
  const secret = process.env.APP_JWT_SECRET?.trim();
  if (!secret || secret.length < 16) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("APP_JWT_SECRET must be set to a random string of at least 16 characters.");
    }
    return new TextEncoder().encode("dev-only-lexisforge-secret-change-in-production");
  }
  return new TextEncoder().encode(secret);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function signSessionToken(user: SessionUser): Promise<string> {
  return new SignJWT({
    sub: user.id,
    username: user.username,
    full_name: user.full_name,
    role: user.role,
    orgId: user.orgId,
    orgName: user.orgName,
    orgRole: user.orgRole,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(getJwtSecretKey());
}

const VALID_ORG_ROLES = new Set<OrgRole>(["owner", "tutor", "teaching_assistant", "student"]);

export async function verifySessionToken(token: string): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecretKey());
    if (
      typeof payload.sub !== "string" ||
      typeof payload.username !== "string" ||
      typeof payload.full_name !== "string" ||
      (payload.role !== "tutor" && payload.role !== "student")
    ) {
      return null;
    }
    const orgRole =
      typeof payload.orgRole === "string" && VALID_ORG_ROLES.has(payload.orgRole as OrgRole)
        ? (payload.orgRole as OrgRole)
        : undefined;
    return {
      id: payload.sub,
      username: payload.username,
      full_name: payload.full_name,
      role: payload.role,
      ...(typeof payload.orgId === "string" ? { orgId: payload.orgId } : {}),
      ...(typeof payload.orgName === "string" ? { orgName: payload.orgName } : {}),
      ...(orgRole ? { orgRole } : {}),
    };
  } catch {
    return null;
  }
}

export function attachSessionCookie(res: NextResponse, token: string): NextResponse {
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  return res;
}

export function clearSessionCookie(res: NextResponse): NextResponse {
  for (const name of [SESSION_COOKIE_NAME, LEGACY_COOKIE_NAME]) {
    res.cookies.set({
      name,
      value: "",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
  }
  return res;
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  if (!isSupabaseConfigured()) return null;
  const cookieStore = await cookies();
  const token =
    cookieStore.get(SESSION_COOKIE_NAME)?.value ??
    cookieStore.get(LEGACY_COOKIE_NAME)?.value;
  if (!token) return null;

  const decoded = await verifySessionToken(token);
  if (!decoded) return null;

  const cached = userActiveCache.get(decoded.id);
  if (
    cached &&
    cached.expiresAt > Date.now() &&
    cached.user.orgId === decoded.orgId
  ) {
    return cached.user;
  }

  // Verify the account still exists and is active in Supabase
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("users")
    .select("id, username, full_name, role, is_active")
    .eq("id", decoded.id)
    .maybeSingle();

  if (error || !data || !data.is_active) {
    userActiveCache.delete(decoded.id);
    return null;
  }

  const activeOrg = await resolveUserActiveOrg(data.id, decoded.orgId, {
    role: data.role as "tutor" | "student",
    fullName: data.full_name,
  }).catch(() => null);

  const sessionUser: SessionUser = {
    id: data.id,
    username: data.username,
    full_name: data.full_name,
    role: data.role as "tutor" | "student",
    ...(activeOrg
      ? {
          orgId: activeOrg.id,
          orgName: activeOrg.name,
          orgRole: activeOrg.orgRole,
        }
      : {}),
  };
  userActiveCache.set(decoded.id, {
    user: sessionUser,
    expiresAt: Date.now() + USER_CACHE_TTL_MS,
  });

  return sessionUser;
}

export async function requireRole(
  role: "tutor" | "student"
): Promise<{ user: SessionUser; errorResponse?: undefined } | { user?: undefined; errorResponse: NextResponse }> {
  if (!isSupabaseConfigured()) {
    return {
      errorResponse: NextResponse.json(
        { error: "Database is not configured yet. Follow SETUP_GUIDE.md." },
        { status: 503 }
      ),
    };
  }
  const user = await getCurrentUser();
  if (!user) {
    return {
      errorResponse: NextResponse.json({ error: "Unauthorized. Please sign in." }, { status: 401 }),
    };
  }
  if (user.role !== role) {
    return {
      errorResponse: NextResponse.json({ error: "Forbidden." }, { status: 403 }),
    };
  }
  return { user };
}
