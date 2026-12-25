import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";
import { generateInviteCode, isSchemaUpgradePending } from "@/lib/tenant";

const ClassSchema = z.object({
  name: z.string().trim().min(1, "Class name is required.").max(100),
  description: z.string().trim().max(300).default(""),
  studentIds: z.array(z.string().uuid()).default([]),
});

export async function GET() {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;

  const supabase = getSupabaseAdmin();
  let classesQuery = supabase.from("classes").select("*").order("created_at", { ascending: false });
  if (auth.user.orgId) {
    classesQuery = classesQuery.eq("org_id", auth.user.orgId);
  }

  let { data: classes, error } = await classesQuery;
  if (error && isSchemaUpgradePending(error)) {
    const fallback = await supabase
      .from("classes")
      .select("*")
      .order("created_at", { ascending: false });
    classes = fallback.data;
    error = fallback.error;
  }

  const { data: memberships } = await supabase
    .from("class_members")
    .select("class_id, student_id");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const memberMap = new Map<string, string[]>();
  for (const m of memberships ?? []) {
    const arr = memberMap.get(m.class_id) ?? [];
    arr.push(m.student_id);
    memberMap.set(m.class_id, arr);
  }

  return NextResponse.json({
    classes: (classes ?? []).map((c) => ({
      ...c,
      studentIds: memberMap.get(c.id) ?? [],
    })),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json().catch(() => null);
  const parsed = ClassSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const insertPayload: Record<string, unknown> = {
    name: parsed.data.name,
    description: parsed.data.description,
  };
  if (auth.user.orgId) {
    insertPayload.org_id = auth.user.orgId;
    insertPayload.invite_code = generateInviteCode("LEXIS");
  }

  let { data: created, error } = await supabase
    .from("classes")
    .insert(insertPayload)
    .select("*")
    .single();

  if (error && isSchemaUpgradePending(error)) {
    const fallback = await supabase
      .from("classes")
      .insert({ name: parsed.data.name, description: parsed.data.description })
      .select("*")
      .single();
    created = fallback.data;
    error = fallback.error;
  }

  if (error || !created) {
    return NextResponse.json({ error: error?.message || "Failed to create class." }, { status: 500 });
  }

  if (parsed.data.studentIds.length > 0) {
    await supabase.from("class_members").insert(
      parsed.data.studentIds.map((student_id) => ({ class_id: created.id, student_id }))
    );
  }

  return NextResponse.json(
    { classItem: { ...created, studentIds: parsed.data.studentIds } },
    { status: 201 }
  );
}
