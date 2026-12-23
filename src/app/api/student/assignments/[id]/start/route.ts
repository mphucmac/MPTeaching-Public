import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import {
  buildWrongOnlyAnswers,
  sanitizeSubmissionForStudent,
} from "@/lib/grading";
import { getSupabaseAdmin } from "@/lib/supabase";
import { AnswerMap, ExamSection, GradingMap, SubmissionRecord } from "@/types/exam";

const StartSchema = z.object({
  retryMode: z.enum(["fresh", "edit_current", "wrong_only"]).default("fresh"),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("student");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const body = await req.json().catch(() => ({}));
  const parsed = StartSchema.safeParse(body);
  const retryMode = parsed.success ? parsed.data.retryMode : "fresh";

  const supabase = getSupabaseAdmin();

  // Verify assignment is published and targeted to student
  const { data: memberships } = await supabase
    .from("class_members")
    .select("class_id")
    .eq("student_id", auth.user.id);
  const classIds = (memberships ?? []).map((m) => m.class_id);

  const targetQuery = supabase
    .from("assignment_targets")
    .select("id")
    .eq("assignment_id", id);
  const { data: match } =
    classIds.length > 0
      ? await targetQuery.or(`student_id.eq.${auth.user.id},class_id.in.(${classIds.join(",")})`).limit(1)
      : await targetQuery.eq("student_id", auth.user.id).limit(1);

  if (!match || match.length === 0) {
    return NextResponse.json({ error: "Assignment not assigned to you." }, { status: 403 });
  }

  const { data: assignment } = await supabase
    .from("assignments")
    .select("*")
    .eq("id", id)
    .eq("status", "published")
    .maybeSingle();

  if (!assignment) {
    return NextResponse.json({ error: "Assignment not found." }, { status: 404 });
  }

  const { data: attempts } = await supabase
    .from("submissions")
    .select("*")
    .eq("assignment_id", id)
    .eq("student_id", auth.user.id)
    .order("attempt_number", { ascending: false });

  const allAttempts = (attempts ?? []) as SubmissionRecord[];
  const existingDraft = allAttempts.find((a) => a.status === "in_progress");
  if (existingDraft) {
    return NextResponse.json({
      submission: sanitizeSubmissionForStudent(existingDraft, false),
    });
  }

  const latestSubmitted = allAttempts.find((a) => a.status === "submitted");
  if (latestSubmitted && !assignment.allow_resubmit) {
    return NextResponse.json(
      { error: "Resubmission is disabled for this assignment." },
      { status: 403 }
    );
  }

  const nextAttemptNumber = (allAttempts[0]?.attempt_number ?? 0) + 1;

  let initialAnswers: AnswerMap = {};
  let initialHighlights = {};

  if (latestSubmitted) {
    initialHighlights = latestSubmitted.highlights ?? {};
    if (retryMode === "edit_current") {
      initialAnswers = latestSubmitted.answers ?? {};
    } else if (retryMode === "wrong_only" && assignment.show_results) {
      initialAnswers = buildWrongOnlyAnswers(
        (assignment.sections ?? []) as ExamSection[],
        latestSubmitted.answers ?? {},
        (latestSubmitted.grading ?? {}) as GradingMap
      );
    }
  }

  const { data: created, error } = await supabase
    .from("submissions")
    .insert({
      assignment_id: id,
      student_id: auth.user.id,
      attempt_number: nextAttemptNumber,
      status: "in_progress",
      answers: initialAnswers,
      highlights: initialHighlights,
      grading: {},
      violations: [],
      violation_count: 0,
    })
    .select("*")
    .single();

  if (error || !created) {
    return NextResponse.json(
      { error: error?.message || "Failed to start attempt." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { submission: sanitizeSubmissionForStudent(created as SubmissionRecord, false) },
    { status: 201 }
  );
}
