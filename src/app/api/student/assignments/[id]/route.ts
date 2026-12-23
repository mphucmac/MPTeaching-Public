import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import {
  hasAnyReviewedGrade,
  sanitizeAssignmentForStudent,
  sanitizeSubmissionForStudent,
} from "@/lib/grading";
import { getSupabaseAdmin } from "@/lib/supabase";
import { AssignmentRecord, SubmissionRecord } from "@/types/exam";

async function studentCanAccessAssignment(studentId: string, assignmentId: string) {
  const supabase = getSupabaseAdmin();
  const { data: memberships } = await supabase
    .from("class_members")
    .select("class_id")
    .eq("student_id", studentId);
  const classIds = (memberships ?? []).map((m) => m.class_id);

  const query = supabase
    .from("assignment_targets")
    .select("id")
    .eq("assignment_id", assignmentId);

  const { data: match } =
    classIds.length > 0
      ? await query.or(`student_id.eq.${studentId},class_id.in.(${classIds.join(",")})`).limit(1)
      : await query.eq("student_id", studentId).limit(1);

  return Boolean(match && match.length > 0);
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("student");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const canAccess = await studentCanAccessAssignment(auth.user.id, id);
  if (!canAccess) {
    return NextResponse.json({ error: "Assignment not assigned to you." }, { status: 403 });
  }

  const supabase = getSupabaseAdmin();
  const [{ data: assignment, error }, { data: attempts }] = await Promise.all([
    supabase
      .from("assignments")
      .select("*")
      .eq("id", id)
      .eq("status", "published")
      .maybeSingle(),
    supabase
      .from("submissions")
      .select("*")
      .eq("assignment_id", id)
      .eq("student_id", auth.user.id)
      .order("attempt_number", { ascending: false }),
  ]);

  if (error || !assignment) {
    return NextResponse.json({ error: "Assignment not found." }, { status: 404 });
  }

  const allAttempts = (attempts ?? []) as SubmissionRecord[];
  const submittedAttempts = allAttempts.filter((a) => a.status === "submitted");
  const activeDraft = allAttempts.find((a) => a.status === "in_progress") ?? null;

  const requestedAttemptId = req.nextUrl.searchParams.get("attemptId");
  const selectedSubmission = requestedAttemptId
    ? allAttempts.find((a) => a.id === requestedAttemptId) ?? null
    : activeDraft ?? submittedAttempts[0] ?? null;

  // SECURITY: Reveal answer keys/feedback ONLY when show_results is TRUE AND
  // either the attempt is submitted OR (review mode AND tutor has reviewed >= 1 question on the draft)
  const isReviewMode = req.nextUrl.searchParams.get("mode") === "review";
  const canSeeFeedback = (sub: SubmissionRecord) =>
    Boolean(assignment.show_results) &&
    (sub.status === "submitted" || (isReviewMode && hasAnyReviewedGrade(sub.grading)));

  const showAnswers =
    isReviewMode && Boolean(selectedSubmission && canSeeFeedback(selectedSubmission));

  const sanitizedAssignment = sanitizeAssignmentForStudent(
    assignment as AssignmentRecord,
    showAnswers
  );

  const sanitizedAttempts = allAttempts.map((sub) =>
    sanitizeSubmissionForStudent(
      sub,
      Boolean(assignment.show_results) && sub.status === "submitted"
    )
  );

  const sanitizedSelected = selectedSubmission
    ? sanitizeSubmissionForStudent(
        selectedSubmission,
        canSeeFeedback(selectedSubmission)
      )
    : null;

  return NextResponse.json({
    assignment: sanitizedAssignment,
    activeDraft: activeDraft
      ? sanitizeSubmissionForStudent(activeDraft, false)
      : null,
    submission: sanitizedSelected,
    attempts: sanitizedAttempts.map((a) => ({
      id: a.id,
      attempt_number: a.attempt_number,
      status: a.status,
      submitted_at: a.submitted_at,
      updated_at: a.updated_at,
      ...(assignment.show_results && a.status === "submitted"
        ? {
            objective_correct: a.objective_correct,
            objective_total: a.objective_total,
            writing_score: a.writing_score,
            writing_max_score: a.writing_max_score,
          }
        : {}),
    })),
  });
}
