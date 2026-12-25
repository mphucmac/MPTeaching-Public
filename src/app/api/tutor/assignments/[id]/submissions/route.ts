import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { countAssignmentItems, countReviewedProgress } from "@/lib/grading";
import { getSupabaseAdmin } from "@/lib/supabase";
import { assertOrgAccess } from "@/lib/tenant";
import { ExamSection, GradingMap } from "@/types/exam";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const supabase = getSupabaseAdmin();
  const [{ data: assignment, error }, { data: targets }, { data: allSubs }, { data: memberships }] =
    await Promise.all([
      supabase.from("assignments").select("*").eq("id", id).maybeSingle(),
      supabase
        .from("assignment_targets")
        .select("class_id, student_id")
        .eq("assignment_id", id),
      supabase
        .from("submissions")
        .select("*")
        .eq("assignment_id", id)
        .order("attempt_number", { ascending: false }),
      supabase.from("class_members").select("class_id, student_id"),
    ]);

  if (error || !assignment) {
    return NextResponse.json({ error: "Assignment not found." }, { status: 404 });
  }
  if (!assertOrgAccess(auth.user, assignment.org_id as string | null | undefined)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const targetedStudentIds = new Set<string>();
  const targetClassIds = new Set<string>();
  for (const t of targets ?? []) {
    if (t.student_id) targetedStudentIds.add(t.student_id);
    if (t.class_id) targetClassIds.add(t.class_id);
  }
  for (const m of memberships ?? []) {
    if (targetClassIds.has(m.class_id)) {
      targetedStudentIds.add(m.student_id);
    }
  }
  // Also include any student who already has a submission
  for (const s of allSubs ?? []) {
    targetedStudentIds.add(s.student_id);
  }

  const studentIdArr = Array.from(targetedStudentIds);
  const { data: students } =
    studentIdArr.length > 0
      ? await supabase
          .from("users")
          .select("id, username, full_name, is_active")
          .in("id", studentIdArr)
          .order("full_name", { ascending: true })
      : { data: [] };

  const subsByStudent = new Map<string, typeof allSubs>();
  for (const s of allSubs ?? []) {
    const arr = subsByStudent.get(s.student_id) ?? [];
    arr.push(s);
    subsByStudent.set(s.student_id, arr);
  }

  const sections = (assignment.sections ?? []) as ExamSection[];
  const counts = countAssignmentItems(sections);

  const rows = (students ?? []).map((student) => {
    const attempts = subsByStudent.get(student.id) ?? [];
    const latestSubmitted = attempts.find((a) => a.status === "submitted") ?? null;
    const activeDraft = attempts.find((a) => a.status === "in_progress") ?? null;
    const latest = latestSubmitted ?? activeDraft ?? null;
    const rev = latest
      ? countReviewedProgress(sections, (latest.grading ?? {}) as GradingMap)
      : { reviewedCount: 0, totalCount: 0, percent: 0 };

    return {
      student,
      attemptCount: attempts.length,
      submittedAttemptCount: attempts.filter((a) => a.status === "submitted").length,
      status: latestSubmitted ? "submitted" : activeDraft ? "in_progress" : "not_started",
      latestSubmission: latest
        ? {
            id: latest.id,
            attempt_number: latest.attempt_number,
            status: latest.status,
            objective_correct: latest.objective_correct,
            objective_total: latest.objective_total,
            writing_score: latest.writing_score,
            writing_max_score: latest.writing_max_score,
            reviewed_count: rev.reviewedCount,
            review_total: rev.totalCount,
            violation_count: latest.violation_count,
            auto_submitted_reason: latest.auto_submitted_reason,
            submitted_at: latest.submitted_at,
            updated_at: latest.updated_at,
          }
        : null,
    };
  });

  return NextResponse.json({
    assignment: {
      id: assignment.id,
      title: assignment.title,
      mode: assignment.mode,
      status: assignment.status,
      show_results: assignment.show_results,
      strict_exam_mode: assignment.strict_exam_mode,
      max_violations: assignment.max_violations,
      time_limit_minutes: assignment.time_limit_minutes,
      due_at: assignment.due_at,
      ...counts,
    },
    rows,
  });
}
