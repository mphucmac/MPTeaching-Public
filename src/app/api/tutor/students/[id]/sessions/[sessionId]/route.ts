import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string; sessionId: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id, sessionId } = await context.params;

  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from("teaching_sessions")
    .delete()
    .eq("id", sessionId)
    .eq("student_id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
