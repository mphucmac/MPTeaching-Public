import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword, invalidateUserCache, requireRole } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";
import { getOrgMemberUserIds } from "@/lib/tenant";

async function canManageStudent(orgId: string | undefined, studentId: string): Promise<boolean> {
  if (!orgId) return true;
  const memberIds = await getOrgMemberUserIds(orgId, ["student"]).catch(() => null);
  if (memberIds === null) return true;
  return memberIds.includes(studentId);
}

const UpdateStudentSchema = z.object({
  fullName: z.string().trim().min(1).max(100).optional(),
  isActive: z.boolean().optional(),
  newPassword: z.string().min(4).max(128).optional(),
  classIds: z.array(z.string().uuid()).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  if (!(await canManageStudent(auth.user.orgId, id))) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = UpdateStudentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const updates: Record<string, unknown> = {};
  if (parsed.data.fullName !== undefined) updates.full_name = parsed.data.fullName;
  if (parsed.data.isActive !== undefined) updates.is_active = parsed.data.isActive;
  if (parsed.data.newPassword) {
    updates.password_hash = await hashPassword(parsed.data.newPassword);
  }

  if (Object.keys(updates).length > 0) {
    const { error } = await supabase
      .from("users")
      .update(updates)
      .eq("id", id)
      .eq("role", "student");

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    invalidateUserCache(id);
  }

  if (parsed.data.classIds !== undefined) {
    await supabase.from("class_members").delete().eq("student_id", id);
    if (parsed.data.classIds.length > 0) {
      await supabase.from("class_members").insert(
        parsed.data.classIds.map((class_id) => ({ class_id, student_id: id }))
      );
    }
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  if (!(await canManageStudent(auth.user.orgId, id))) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const supabase = getSupabaseAdmin();
  const { error } = await supabase.from("users").delete().eq("id", id).eq("role", "student");
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  invalidateUserCache(id);
  return NextResponse.json({ ok: true });
}
