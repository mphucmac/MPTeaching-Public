import { SignJWT, jwtVerify } from "jose";

export interface ParentSharePayload {
  purpose: "parent_portal";
  studentId: string;
  orgId?: string;
  includeTuition: boolean;
  expiresAt: string;
}

function getSigningKey(): Uint8Array {
  const secret = process.env.APP_JWT_SECRET;
  if (!secret || secret.length < 16) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("APP_JWT_SECRET must be at least 16 characters.");
    }
    return new TextEncoder().encode("dev-only-lexisforge-secret-change-in-production");
  }
  return new TextEncoder().encode(secret);
}

export async function signParentShareToken(params: {
  studentId: string;
  orgId?: string;
  includeTuition?: boolean;
  expiresInDays?: number;
}): Promise<{ token: string; expiresAt: string }> {
  const days = Math.max(1, Math.min(90, params.expiresInDays ?? 30));
  const expSeconds = Math.floor(Date.now() / 1000) + days * 86400;
  const expiresAt = new Date(expSeconds * 1000).toISOString();

  const token = await new SignJWT({
    purpose: "parent_portal",
    studentId: params.studentId,
    ...(params.orgId ? { orgId: params.orgId } : {}),
    includeTuition: Boolean(params.includeTuition),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expSeconds)
    .sign(getSigningKey());

  return { token, expiresAt };
}

export async function verifyParentShareToken(token: string): Promise<ParentSharePayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSigningKey());
    if (payload.purpose !== "parent_portal" || typeof payload.studentId !== "string") {
      return null;
    }
    return {
      purpose: "parent_portal",
      studentId: payload.studentId,
      orgId: typeof payload.orgId === "string" ? payload.orgId : undefined,
      includeTuition: Boolean(payload.includeTuition),
      expiresAt: typeof payload.exp === "number" ? new Date(payload.exp * 1000).toISOString() : "",
    };
  } catch {
    return null;
  }
}
