import { NextResponse } from "next/server";
import { extractMistakeItems } from "@/lib/analytics";
import { requireRole } from "@/lib/auth";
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
    .select("assignment_id");

  const { data: targets } =
    classIds.length > 0
      ? await targetQuery.or(
          `student_id.eq.${auth.user.id},class_id.in.(${classIds.join(",")})`
        )
      : await targetQuery.eq("student_id", auth.user.id);

  const assignedIds = Array.from(
    new Set((targets ?? []).map((t) => t.assignment_id))
  );
  if (assignedIds.length === 0) {
    return NextResponse.json({ mistakes: [], totalCount: 0 });
  }

  // STRICT SECURITY: Only include published assignments where show_results === true!
  const { data: assignments, error: aErr } = await supabase
    .from("assignments")
    .select("id, title, sections, show_results")
    .in("id", assignedIds)
    .eq("status", "published")
    .eq("show_results", true)
    .order("created_at", { ascending: false });

  if (aErr) {
    return NextResponse.json({ error: aErr.message }, { status: 500 });
  }
  if (!assignments || assignments.length === 0) {
    return NextResponse.json({ mistakes: [], totalCount: 0 });
  }

  const visibleIds = assignments.map((a) => a.id);
  const { data: submissions, error: sErr } = await supabase
    .from("submissions")
    .select("id, assignment_id, attempt_number, status, answers, grading, updated_at")
    .eq("student_id", auth.user.id)
    .in("assignment_id", visibleIds)
    .order("attempt_number", { ascending: false });

  if (sErr) {
    return NextResponse.json({ error: sErr.message }, { status: 500 });
  }

  const latestSubByAssignment = new Map<string, NonNullable<typeof submissions>[number]>();
  for (const s of submissions ?? []) {
    if (!latestSubByAssignment.has(s.assignment_id)) {
      latestSubByAssignment.set(s.assignment_id, s);
    }
  }

  const records = assignments
    .map((a) => {
      const sub = latestSubByAssignment.get(a.id);
      if (!sub) return null;
      return {
        assignmentId: a.id,
        assignmentTitle: a.title,
        sections: (a.sections ?? []) as ExamSection[],
        answers: (sub.answers ?? {}) as AnswerMap,
        grading: (sub.grading ?? {}) as GradingMap,
        status: sub.status as "in_progress" | "submitted",
        updatedAt: sub.updated_at,
        showResults: Boolean(a.show_results),
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  const mistakes = extractMistakeItems(records, { onlyVisibleToStudent: true });
  return NextResponse.json({ mistakes, totalCount: mistakes.length });
}
