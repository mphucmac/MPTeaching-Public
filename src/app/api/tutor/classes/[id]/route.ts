import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";
import { assertOrgAccess, generateInviteCode } from "@/lib/tenant";

const UpdateClassSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(300).optional(),
  studentIds: z.array(z.string().uuid()).optional(),
  regenerateInviteCode: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const body = await req.json().catch(() => null);
  const parsed = UpdateClassSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: existing } = await supabase
    .from("classes")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Class not found." }, { status: 404 });
  }
  if (!assertOrgAccess(auth.user, existing.org_id as string | null | undefined)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.description !== undefined) updates.description = parsed.data.description;
  let newInviteCode: string | undefined;
  if (parsed.data.regenerateInviteCode) {
    newInviteCode = generateInviteCode("LEXIS");
    updates.invite_code = newInviteCode;
  }

  if (Object.keys(updates).length > 0) {
    const { error } = await supabase.from("classes").update(updates).eq("id", id);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  if (parsed.data.studentIds !== undefined) {
    await supabase.from("class_members").delete().eq("class_id", id);
    if (parsed.data.studentIds.length > 0) {
      await supabase.from("class_members").insert(
        parsed.data.studentIds.map((student_id) => ({ class_id: id, student_id }))
      );
    }
  }

  return NextResponse.json({ ok: true, ...(newInviteCode ? { invite_code: newInviteCode } : {}) });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const supabase = getSupabaseAdmin();
  const { data: existing } = await supabase
    .from("classes")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (existing && !assertOrgAccess(auth.user, existing.org_id as string | null | undefined)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const { error } = await supabase.from("classes").delete().eq("id", id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
