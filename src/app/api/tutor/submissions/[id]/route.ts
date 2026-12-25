import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";
import { assertOrgAccess } from "@/lib/tenant";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const supabase = getSupabaseAdmin();
  const { data: submission, error } = await supabase
    .from("submissions")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error || !submission) {
    return NextResponse.json({ error: "Submission not found." }, { status: 404 });
  }

  const [{ data: assignment }, { data: student }, { data: allAttempts }] =
    await Promise.all([
      supabase.from("assignments").select("*").eq("id", submission.assignment_id).single(),
      supabase
        .from("users")
        .select("id, username, full_name")
        .eq("id", submission.student_id)
        .single(),
      supabase
        .from("submissions")
        .select("id, attempt_number, status, objective_correct, objective_total, writing_score, writing_max_score, violation_count, submitted_at")
        .eq("assignment_id", submission.assignment_id)
        .eq("student_id", submission.student_id)
        .order("attempt_number", { ascending: false }),
    ]);

  if (!assignment || !assertOrgAccess(auth.user, assignment.org_id as string | null | undefined)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  return NextResponse.json({
    submission,
    assignment,
    student,
    attempts: allAttempts ?? [],
  });
}
