import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { attachSessionCookie, signSessionToken, verifyPassword } from "@/lib/auth";
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  recordFailedLogin,
} from "@/lib/rate-limit";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";

const LoginSchema = z.object({
  username: z.string().trim().min(1, "Username is required."),
  password: z.string().min(1, "Password is required."),
});

export async function POST(req: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "Database is not configured. See SETUP_GUIDE.md." },
      { status: 503 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid credentials." },
      { status: 400 }
    );
  }

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    "unknown";
  const userKey = `user:${ip}:${parsed.data.username.toLowerCase()}`;
  const ipKey = `ip:${ip}`;

  const userLimit = checkLoginRateLimit(userKey, 10);
  const ipLimit = checkLoginRateLimit(ipKey, 30);
  if (!userLimit.allowed || !ipLimit.allowed) {
    const retryAfter = Math.max(userLimit.retryAfterSeconds, ipLimit.retryAfterSeconds);
    return NextResponse.json(
      { error: "Too many failed sign-in attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: user, error } = await supabase
    .from("users")
    .select("id, username, full_name, password_hash, role, is_active")
    .ilike("username", parsed.data.username)
    .maybeSingle();

  if (error || !user) {
    recordFailedLogin(userKey);
    recordFailedLogin(ipKey);
    return NextResponse.json({ error: "Invalid username or password." }, { status: 401 });
  }

  if (!user.is_active) {
    return NextResponse.json(
      { error: "This account has been deactivated. Please contact your tutor." },
      { status: 403 }
    );
  }

  const valid = await verifyPassword(parsed.data.password, user.password_hash);
  if (!valid) {
    recordFailedLogin(userKey);
    recordFailedLogin(ipKey);
    return NextResponse.json({ error: "Invalid username or password." }, { status: 401 });
  }

  clearLoginRateLimit(userKey);

  const sessionUser = {
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    role: user.role as "tutor" | "student",
  };
  const token = await signSessionToken(sessionUser);
  const res = NextResponse.json({ user: sessionUser });
  return attachSessionCookie(res, token);
}
