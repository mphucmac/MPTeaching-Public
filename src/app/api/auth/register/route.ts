import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { attachSessionCookie, hashPassword, signSessionToken } from "@/lib/auth";
import {
  checkRateLimitDistributed,
  clearRateLimitDistributed,
  recordRateLimitFailureDistributed,
} from "@/lib/rate-limit";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";
import { createOrganizationForOwner, isSchemaUpgradePending, seedStarterWorkspaceContent } from "@/lib/tenant";
import { SessionUser } from "@/types/exam";

const BaseFields = {
  username: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters.")
    .max(50)
    .regex(/^[a-zA-Z0-9._-]+$/, "Use only letters, numbers, dots, underscores, or hyphens."),
  fullName: z.string().trim().min(2, "Full name is required.").max(100),
  password: z.string().min(6, "Password must be at least 6 characters.").max(128),
};

const RegisterSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("tutor_workspace"),
    ...BaseFields,
    workspaceName: z.string().trim().min(2, "Workspace name is required.").max(100),
  }),
  z.object({
    mode: z.literal("student_invite"),
    ...BaseFields,
    inviteCode: z.string().trim().min(4, "Class invite code is required.").max(32),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    if (!isSupabaseConfigured()) {
      return NextResponse.json(
        { error: "Database is not configured. See SETUP_GUIDE.md." },
        { status: 503 }
      );
    }

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    "unknown";
  const rlKey = `register:ip:${ip}`;
  const limit = await checkRateLimitDistributed(rlKey, 15, 15 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many registration attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = RegisterSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid registration details." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const usernameLower = parsed.data.username.toLowerCase();

  const { data: existingUser } = await supabase
    .from("users")
    .select("id")
    .ilike("username", usernameLower)
    .maybeSingle();

  if (existingUser) {
    await recordRateLimitFailureDistributed(rlKey);
    return NextResponse.json(
      { error: "That username is already taken. Please pick another one." },
      { status: 409 }
    );
  }

  if (parsed.data.mode === "tutor_workspace") {
    const passwordHash = await hashPassword(parsed.data.password);
    const { data: created, error } = await supabase
      .from("users")
      .insert({
        username: usernameLower,
        full_name: parsed.data.fullName,
        password_hash: passwordHash,
        role: "tutor",
        is_active: true,
      })
      .select("id, username, full_name, role")
      .single();

    if (error || !created) {
      return NextResponse.json(
        { error: error?.message || "Failed to create teacher account." },
        { status: 500 }
      );
    }

    const org = await createOrganizationForOwner(
      created.id,
      parsed.data.workspaceName
    );
    if (org) {
      await seedStarterWorkspaceContent({ orgId: org.id, ownerUserId: created.id }).catch(() => null);
    }
    await clearRateLimitDistributed(rlKey);

    const sessionUser: SessionUser = {
      id: created.id,
      username: created.username,
      full_name: created.full_name,
      role: "tutor",
      ...(org
        ? {
            orgId: org.id,
            orgName: org.name,
            orgRole: org.orgRole,
          }
        : {}),
    };
    const token = await signSessionToken(sessionUser);
    return attachSessionCookie(NextResponse.json({ user: sessionUser }, { status: 201 }), token);
  }

  // Student join by class invite code
  const codeUpper = parsed.data.inviteCode.trim().toUpperCase();
  const { data: cls, error: cErr } = await supabase
    .from("classes")
    .select("id, name, org_id, invite_code")
    .ilike("invite_code", codeUpper)
    .maybeSingle();

  if (cErr) {
    if (isSchemaUpgradePending(cErr)) {
      return NextResponse.json(
        {
          error:
            "Invite-code joining requires running supabase/migrations/001_v2_multi_tenant.sql first.",
        },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: cErr.message }, { status: 500 });
  }

  if (!cls) {
    await recordRateLimitFailureDistributed(rlKey);
    return NextResponse.json(
      { error: "Invalid class invite code. Please check with your teacher." },
      { status: 404 }
    );
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const { data: created, error: uErr } = await supabase
    .from("users")
    .insert({
      username: usernameLower,
      full_name: parsed.data.fullName,
      password_hash: passwordHash,
      role: "student",
      is_active: true,
    })
    .select("id, username, full_name, role")
    .single();

  if (uErr || !created) {
    return NextResponse.json(
      { error: uErr?.message || "Failed to create student account." },
      { status: 500 }
    );
  }

  await supabase
    .from("class_members")
    .upsert({ class_id: cls.id, student_id: created.id }, { onConflict: "class_id,student_id" });

  let orgName: string | undefined;
  if (cls.org_id) {
    await supabase
      .from("org_members")
      .upsert(
        { org_id: cls.org_id, user_id: created.id, org_role: "student" },
        { onConflict: "org_id,user_id" }
      );
    const { data: orgRow } = await supabase
      .from("organizations")
      .select("name")
      .eq("id", cls.org_id)
      .maybeSingle();
    orgName = orgRow?.name;
  }

  await clearRateLimitDistributed(rlKey);

  const sessionUser: SessionUser = {
    id: created.id,
    username: created.username,
    full_name: created.full_name,
    role: "student",
    ...(cls.org_id
      ? {
          orgId: cls.org_id,
          orgName,
          orgRole: "student" as const,
        }
      : {}),
  };
  const token = await signSessionToken(sessionUser);
  return attachSessionCookie(
    NextResponse.json({ user: sessionUser, joinedClass: { id: cls.id, name: cls.name } }, { status: 201 }),
    token
  );
  } catch (err) {
    console.error("Register route error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Authentication error." },
      { status: 500 }
    );
  }
}
