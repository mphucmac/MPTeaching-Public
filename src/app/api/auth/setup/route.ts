import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { attachSessionCookie, hashPassword, signSessionToken } from "@/lib/auth";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";
import { createOrganizationForOwner, seedStarterWorkspaceContent } from "@/lib/tenant";

const SetupSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters.")
    .max(50)
    .regex(/^[a-zA-Z0-9._-]+$/, "Use only letters, numbers, dots, underscores, or hyphens."),
  fullName: z.string().trim().min(2, "Full name is required.").max(100),
  password: z.string().min(6, "Password must be at least 6 characters.").max(128),
});

export async function POST(req: NextRequest) {
  try {
    if (!isSupabaseConfigured()) {
      return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
    }

  const body = await req.json().catch(() => null);
  const parsed = SetupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();

  // Only allowed when zero tutors exist
  const { count } = await supabase
    .from("users")
    .select("id", { count: "exact", head: true })
    .eq("role", "tutor");

  if ((count ?? 0) > 0) {
    return NextResponse.json(
      { error: "Tutor account has already been initialized. Please sign in." },
      { status: 403 }
    );
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const { data: created, error } = await supabase
    .from("users")
    .insert({
      username: parsed.data.username.toLowerCase(),
      full_name: parsed.data.fullName,
      password_hash: passwordHash,
      role: "tutor",
      is_active: true,
    })
    .select("id, username, full_name, role")
    .single();

  if (error || !created) {
    return NextResponse.json(
      { error: error?.message || "Failed to create tutor account." },
      { status: 500 }
    );
  }

  const activeOrg = await createOrganizationForOwner(
    created.id,
    `${created.full_name}'s Workspace`
  ).catch(() => null);
  if (activeOrg) {
    await seedStarterWorkspaceContent({ orgId: activeOrg.id, ownerUserId: created.id }).catch(() => null);
  }

  const sessionUser = {
    id: created.id,
    username: created.username,
    full_name: created.full_name,
    role: "tutor" as const,
    ...(activeOrg
      ? {
          orgId: activeOrg.id,
          orgName: activeOrg.name,
          orgRole: activeOrg.orgRole,
        }
      : {}),
  };
  const token = await signSessionToken(sessionUser);
  const res = NextResponse.json({ user: sessionUser }, { status: 201 });
  return attachSessionCookie(res, token);
  } catch (err) {
    console.error("Setup route error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Authentication error." },
      { status: 500 }
    );
  }
}
