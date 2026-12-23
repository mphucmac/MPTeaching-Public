import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import {
  countAnsweredProgress,
  countAssignmentItems,
  hasAnyReviewedGrade,
} from "@/lib/grading";
import { getSupabaseAdmin } from "@/lib/supabase";
import { AnswerMap, ExamSection, GradingMap } from "@/types/exam";

export async function GET() {
  const auth = await requireRole("student");
  if (auth.errorResponse) return auth.errorResponse;

  const supabase = getSupabaseAdmin();
  const { data: memberships } = await supabase
    .from("class_members")
    .select("class_id")
    .eq("student_id", auth.user.id);

  const classIds = (memberships ?? []).map((m) => m.class_id);

  const targetQuery = supabase
    .from("assignment_targets")
    .select("assignment_id, class_id, student_id");

  const { data: targets } =
    classIds.length > 0
      ? await targetQuery.or(
          `student_id.eq.${auth.user.id},class_id.in.(${classIds.join(",")})`
        )
      : await targetQuery.eq("student_id", auth.user.id);

  const assignedIds = Array.from(new Set((targets ?? []).map((t) => t.assignment_id)));
  if (assignedIds.length === 0) {
    return NextResponse.json({ assignments: [] });
  }

  const [{ data: assignments, error }, { data: submissions }] = await Promise.all([
    supabase
      .from("assignments")
      .select(
        "id, title, description, mode, status, show_results, allow_resubmit, due_at, time_limit_minutes, strict_exam_mode, max_violations, sections, created_at"
      )
      .in("id", assignedIds)
      .eq("status", "published")
      .order("created_at", { ascending: false }),
    supabase
      .from("submissions")
      .select(
        "id, assignment_id, attempt_number, status, answers, grading, objective_correct, objective_total, writing_score, writing_max_score, submitted_at, updated_at"
      )
      .eq("student_id", auth.user.id)
      .in("assignment_id", assignedIds)
      .order("attempt_number", { ascending: false }),
  ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const subsByAssignment = new Map<string, typeof submissions>();
  for (const s of submissions ?? []) {
    const arr = subsByAssignment.get(s.assignment_id) ?? [];
    arr.push(s);
    subsByAssignment.set(s.assignment_id, arr);
  }

  return NextResponse.json({
    assignments: (assignments ?? []).map((a) => {
      const sections = (a.sections ?? []) as ExamSection[];
      const counts = countAssignmentItems(sections);
      const attempts = subsByAssignment.get(a.id) ?? [];
      const inProgress = attempts.find((x) => x.status === "in_progress") ?? null;
      const latestSubmitted = attempts.find((x) => x.status === "submitted") ?? null;

      const completion = countAnsweredProgress(
        sections,
        (inProgress ?? latestSubmitted)?.answers as AnswerMap | undefined
      );
      const hasReviewedFeedback =
        Boolean(a.show_results) &&
        hasAnyReviewedGrade(
          (latestSubmitted ?? inProgress)?.grading as GradingMap | undefined
        );

      // STRICT SECURITY: Never expose score numbers if show_results is false!
      const summary = latestSubmitted
        ? a.show_results
          ? {
              status: "submitted" as const,
              attemptCount: attempts.filter((x) => x.status === "submitted").length,
              submittedAt: latestSubmitted.submitted_at,
              objectiveCorrect: latestSubmitted.objective_correct,
              objectiveTotal: latestSubmitted.objective_total,
              writingScore: latestSubmitted.writing_score,
              writingMaxScore: latestSubmitted.writing_max_score,
            }
          : {
              status: "submitted" as const,
              attemptCount: attempts.filter((x) => x.status === "submitted").length,
              submittedAt: latestSubmitted.submitted_at,
            }
        : inProgress
        ? {
            status: "in_progress" as const,
            attemptCount: attempts.filter((x) => x.status === "submitted").length,
            submissionId: inProgress.id,
          }
        : {
            status: "not_started" as const,
            attemptCount: 0,
          };

      return {
        id: a.id,
        title: a.title,
        description: a.description,
        mode: a.mode,
        show_results: a.show_results,
        allow_resubmit: a.allow_resubmit,
        due_at: a.due_at,
        time_limit_minutes: a.time_limit_minutes,
        strict_exam_mode: a.strict_exam_mode,
        max_violations: a.max_violations,
        created_at: a.created_at,
        categories: Array.from(new Set(sections.map((s) => s.category))),
        ...counts,
        completion,
        hasReviewedFeedback,
        summary,
        hasActiveDraft: Boolean(inProgress),
      };
    }),
  });
}
