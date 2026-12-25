import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  computeSessionTrend,
  computeSkillBreakdown,
  extractMistakeItems,
} from "@/lib/analytics";
import { requireRole } from "@/lib/auth";
import {
  countAnsweredProgress,
  countAssignmentItems,
  countReviewedProgress,
} from "@/lib/grading";
import { getSupabaseAdmin } from "@/lib/supabase";
import { assertOrgAccess, canTutorManageStudent } from "@/lib/tenant";
import { AnswerMap, ExamSection, GradingMap } from "@/types/exam";

const StartSubmissionSchema = z.object({
  assignmentId: z.string().uuid(),
});

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;
  if (!(await canTutorManageStudent(auth.user.orgId, id))) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const supabase = getSupabaseAdmin();
  const { data: student, error: studentErr } = await supabase
    .from("users")
    .select("id, username, full_name, is_active, created_at")
    .eq("id", id)
    .eq("role", "student")
    .maybeSingle();

  if (studentErr || !student) {
    return NextResponse.json({ error: "Student not found." }, { status: 404 });
  }

  const { data: memberships } = await supabase
    .from("class_members")
    .select("class_id")
    .eq("student_id", id);
  const classIds = (memberships ?? []).map((m) => m.class_id);

  const [{ data: classes }, { data: targets }] = await Promise.all([
    classIds.length > 0
      ? supabase.from("classes").select("id, name").in("id", classIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    classIds.length > 0
      ? supabase
          .from("assignment_targets")
          .select("assignment_id")
          .or(`student_id.eq.${id},class_id.in.(${classIds.join(",")})`)
      : supabase
          .from("assignment_targets")
          .select("assignment_id")
          .eq("student_id", id),
  ]);

  const assignedIds = Array.from(
    new Set((targets ?? []).map((t) => t.assignment_id))
  );

  if (assignedIds.length === 0) {
    return NextResponse.json({
      student: { ...student, classes: classes ?? [] },
      assignments: [],
      skillBreakdown: [],
      sessionTrend: [],
      mistakeCount: 0,
    });
  }

  const [{ data: assignments, error: assignErr }, { data: submissions }] =
    await Promise.all([
      supabase
        .from("assignments")
        .select(
          "id, title, description, mode, status, show_results, allow_resubmit, due_at, time_limit_minutes, strict_exam_mode, sections, created_at"
        )
        .in("id", assignedIds)
        .order("created_at", { ascending: false }),
      supabase
        .from("submissions")
        .select(
          "id, assignment_id, attempt_number, status, answers, grading, objective_correct, objective_total, writing_score, writing_max_score, violation_count, submitted_at, updated_at"
        )
        .eq("student_id", id)
        .in("assignment_id", assignedIds)
        .order("attempt_number", { ascending: false }),
    ]);

  if (assignErr) {
    return NextResponse.json({ error: assignErr.message }, { status: 500 });
  }

  const subsByAssignment = new Map<string, NonNullable<typeof submissions>>();
  for (const s of submissions ?? []) {
    const arr = subsByAssignment.get(s.assignment_id) ?? [];
    arr.push(s);
    subsByAssignment.set(s.assignment_id, arr);
  }

  const rows = (assignments ?? []).map((a) => {
    const sections = (a.sections ?? []) as ExamSection[];
    const counts = countAssignmentItems(sections);
    const categories = Array.from(new Set(sections.map((s) => s.category)));
    const attempts = subsByAssignment.get(a.id) ?? [];
    const latest = attempts[0] ?? null;

    const completion = countAnsweredProgress(
      sections,
      latest?.answers as AnswerMap | undefined
    );
    const reviewProgress = countReviewedProgress(
      sections,
      latest?.grading as GradingMap | undefined
    );

    return {
      id: a.id,
      title: a.title,
      description: a.description,
      mode: a.mode,
      status: a.status,
      show_results: a.show_results,
      allow_resubmit: a.allow_resubmit,
      due_at: a.due_at,
      time_limit_minutes: a.time_limit_minutes,
      strict_exam_mode: a.strict_exam_mode,
      created_at: a.created_at,
      categories,
      ...counts,
      completion,
      reviewProgress,
      attemptCount: attempts.length,
      latestSubmission: latest
        ? {
            id: latest.id,
            attempt_number: latest.attempt_number,
            status: latest.status,
            objective_correct: latest.objective_correct,
            objective_total: latest.objective_total,
            writing_score: latest.writing_score,
            writing_max_score: latest.writing_max_score,
            violation_count: latest.violation_count,
            submitted_at: latest.submitted_at,
            updated_at: latest.updated_at,
          }
        : null,
    };
  });

  const analyticsRecords = (assignments ?? [])
    .map((a) => {
      const latest = (subsByAssignment.get(a.id) ?? [])[0];
      if (!latest) return null;
      return {
        assignmentId: a.id,
        assignmentTitle: a.title,
        title: a.title,
        createdAt: a.created_at,
        sections: (a.sections ?? []) as ExamSection[],
        answers: (latest.answers ?? {}) as AnswerMap,
        grading: (latest.grading ?? {}) as GradingMap,
        status: latest.status as "in_progress" | "submitted",
        updatedAt: latest.updated_at,
        showResults: Boolean(a.show_results),
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  const skillBreakdown = computeSkillBreakdown(analyticsRecords);
  const sessionTrend = computeSessionTrend(analyticsRecords);
  const mistakeCount = extractMistakeItems(analyticsRecords).length;

  return NextResponse.json({
    student: { ...student, classes: classes ?? [] },
    assignments: rows,
    skillBreakdown,
    sessionTrend,
    mistakeCount,
  });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;
  if (!(await canTutorManageStudent(auth.user.orgId, id))) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = StartSubmissionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid assignmentId." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: existing } = await supabase
    .from("submissions")
    .select("*")
    .eq("assignment_id", parsed.data.assignmentId)
    .eq("student_id", id)
    .order("attempt_number", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing) {
    return NextResponse.json({ submission: existing });
  }

  const { data: assignment, error: assignErr } = await supabase
    .from("assignments")
    .select("id, org_id, sections")
    .eq("id", parsed.data.assignmentId)
    .maybeSingle();

  if (assignErr || !assignment) {
    return NextResponse.json({ error: "Assignment not found." }, { status: 404 });
  }
  if (!assertOrgAccess(auth.user, assignment.org_id as string | null | undefined)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const counts = countAssignmentItems((assignment.sections ?? []) as ExamSection[]);
  const { data: created, error: createErr } = await supabase
    .from("submissions")
    .insert({
      assignment_id: assignment.id,
      student_id: id,
      attempt_number: 1,
      status: "in_progress",
      answers: {},
      highlights: {},
      grading: {},
      objective_correct: 0,
      objective_total: counts.objectiveCount,
      writing_score: null,
      writing_max_score: counts.writingMaxScore,
      violations: [],
      violation_count: 0,
    })
    .select("*")
    .single();

  if (createErr || !created) {
    return NextResponse.json(
      { error: createErr?.message || "Failed to initialize submission." },
      { status: 500 }
    );
  }

  return NextResponse.json({ submission: created }, { status: 201 });
}
