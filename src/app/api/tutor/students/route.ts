import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword, requireRole } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";

const CreateStudentSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters.")
    .max(50)
    .regex(/^[a-zA-Z0-9._-]+$/, "Use only letters, numbers, dots, underscores, or hyphens."),
  fullName: z.string().trim().min(1, "Full name is required.").max(100),
  password: z.string().min(4, "Password must be at least 4 characters.").max(128),
  classIds: z.array(z.string().uuid()).default([]),
});

export async function GET() {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;

  const supabase = getSupabaseAdmin();
  const [{ data: students, error }, { data: memberships }] = await Promise.all([
    supabase
      .from("users")
      .select("id, username, full_name, is_active, created_at")
      .eq("role", "student")
      .order("created_at", { ascending: false }),
    supabase.from("class_members").select("class_id, student_id"),
  ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const classMap = new Map<string, string[]>();
  for (const m of memberships ?? []) {
    const arr = classMap.get(m.student_id) ?? [];
    arr.push(m.class_id);
    classMap.set(m.student_id, arr);
  }

  return NextResponse.json({
    students: (students ?? []).map((s) => ({
      ...s,
      classIds: classMap.get(s.id) ?? [],
    })),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json().catch(() => null);
  const parsed = CreateStudentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const usernameLower = parsed.data.username.toLowerCase();

  const { data: existing } = await supabase
    .from("users")
    .select("id")
    .ilike("username", usernameLower)
    .maybeSingle();

  if (existing) {
    return NextResponse.json({ error: "Username already exists." }, { status: 409 });
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const { data: created, error } = await supabase
    .from("users")
    .insert({
      username: usernameLower,
      full_name: parsed.data.fullName,
      password_hash: passwordHash,
      role: "student",
      is_active: true,
    })
    .select("id, username, full_name, is_active, created_at")
    .single();

  if (error || !created) {
    return NextResponse.json({ error: error?.message || "Failed to create student." }, { status: 500 });
  }

  if (parsed.data.classIds.length > 0) {
    await supabase.from("class_members").insert(
      parsed.data.classIds.map((class_id) => ({ class_id, student_id: created.id }))
    );
  }

  return NextResponse.json(
    { student: { ...created, classIds: parsed.data.classIds } },
    { status: 201 }
  );
}
