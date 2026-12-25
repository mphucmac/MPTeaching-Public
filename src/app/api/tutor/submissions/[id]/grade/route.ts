import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { evaluateSubmission } from "@/lib/grading";
import { getSupabaseAdmin } from "@/lib/supabase";
import { assertOrgAccess } from "@/lib/tenant";
import { ErrorPairDecision, ExamSection, GradingMap } from "@/types/exam";

const InlineCommentSchema = z.object({
  id: z.string().min(1),
  startOffset: z.number().int().min(0),
  endOffset: z.number().int().min(0),
  quotedText: z.string(),
  comment: z.string().min(1),
  createdAt: z.string(),
});

const ErrorPairDecisionSchema = z.object({
  decision: z.enum(["correct", "wrong"]).nullable(),
  tutorCorrection: z.string().optional(),
});

const GradePatchSchema = z.object({
  grading: z.record(
    z.string(),
    z.object({
      manualOverride: z.boolean().nullable().optional(),
      manualErrorCorrectCount: z.number().int().min(0).nullable().optional(),
      tutorCorrection: z.string().optional(),
      errorPairDecisions: z.record(z.string(), ErrorPairDecisionSchema).optional(),
      audioTimestampSec: z.number().min(0).max(86400).nullable().optional(),
      tutorComment: z.string().optional(),
      reviewed: z.boolean().optional(),
      writingScore: z.number().min(0).nullable().optional(),
      inlineComments: z.array(InlineCommentSchema).optional(),
    })
  ),
  answerKeys: z.record(z.string(), z.string()).optional(),
  explanations: z.record(z.string(), z.string()).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const body = await req.json().catch(() => null);
  const parsed = GradePatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid grading payload." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: submission, error } = await supabase
    .from("submissions")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error || !submission) {
    return NextResponse.json({ error: "Submission not found." }, { status: 404 });
  }

  const { data: assignment } = await supabase
    .from("assignments")
    .select("*")
    .eq("id", submission.assignment_id)
    .single();

  if (!assignment) {
    return NextResponse.json({ error: "Assignment not found." }, { status: 404 });
  }
  if (!assertOrgAccess(auth.user, assignment.org_id as string | null | undefined)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  let updatedSections = (assignment.sections ?? []) as ExamSection[];
  const answerKeysPatch = parsed.data.answerKeys ?? {};
  const explanationsPatch = parsed.data.explanations ?? {};
  let sectionsChanged = false;

  if (
    Object.keys(answerKeysPatch).length > 0 ||
    Object.keys(explanationsPatch).length > 0
  ) {
    updatedSections = updatedSections.map((section) => ({
      ...section,
      questions: section.questions.map((q) => {
        const hasKeyUpdate = Object.prototype.hasOwnProperty.call(answerKeysPatch, q.id);
        const hasExpUpdate = Object.prototype.hasOwnProperty.call(explanationsPatch, q.id);
        if (!hasKeyUpdate && !hasExpUpdate) return q;

        const nextKey = hasKeyUpdate ? answerKeysPatch[q.id].trim() : q.correctAnswer;
        const nextExp = hasExpUpdate ? explanationsPatch[q.id] : q.explanation;

        if (nextKey !== (q.correctAnswer ?? "") || nextExp !== (q.explanation ?? "")) {
          sectionsChanged = true;
        }
        return {
          ...q,
          ...(hasKeyUpdate ? { correctAnswer: nextKey } : {}),
          ...(hasExpUpdate ? { explanation: nextExp } : {}),
        };
      }),
    }));

    if (sectionsChanged) {
      const { error: assignErr } = await supabase
        .from("assignments")
        .update({ sections: updatedSections })
        .eq("id", submission.assignment_id);
      if (assignErr) {
        return NextResponse.json({ error: assignErr.message }, { status: 500 });
      }
    }
  }

  const existing = (submission.grading ?? {}) as GradingMap;
  const merged: GradingMap = { ...existing };

  for (const [qid, patch] of Object.entries(parsed.data.grading)) {
    const { errorPairDecisions, ...restPatch } = patch;
    let normalizedPairDecisions: Record<number, ErrorPairDecision> | undefined;
    if (errorPairDecisions) {
      normalizedPairDecisions = {};
      for (const [k, v] of Object.entries(errorPairDecisions)) {
        const idx = Number(k);
        if (Number.isInteger(idx) && idx >= 0) {
          normalizedPairDecisions[idx] = v;
        }
      }
    }
    merged[qid] = {
      ...(merged[qid] ?? {}),
      ...restPatch,
      ...(normalizedPairDecisions !== undefined
        ? { errorPairDecisions: normalizedPairDecisions }
        : {}),
    };
  }

  const evaluated = evaluateSubmission(
    updatedSections,
    submission.answers ?? {},
    merged
  );

  const { data: updated, error: updateErr } = await supabase
    .from("submissions")
    .update({
      grading: evaluated.grading,
      objective_correct: evaluated.objectiveCorrect,
      objective_total: evaluated.objectiveTotal,
      writing_score: evaluated.writingScore,
      writing_max_score: evaluated.writingMaxScore,
    })
    .eq("id", id)
    .select("*")
    .single();

  if (updateErr) {
    return NextResponse.json({ error: updateErr.message }, { status: 500 });
  }

  // Re-evaluate any other submitted attempts for this assignment if official answer keys changed
  if (sectionsChanged) {
    const { data: otherSubs } = await supabase
      .from("submissions")
      .select("id, answers, grading")
      .eq("assignment_id", submission.assignment_id)
      .eq("status", "submitted")
      .neq("id", id);

    for (const other of otherSubs ?? []) {
      const otherEval = evaluateSubmission(
        updatedSections,
        other.answers ?? {},
        (other.grading ?? {}) as GradingMap
      );
      await supabase
        .from("submissions")
        .update({
          grading: otherEval.grading,
          objective_correct: otherEval.objectiveCorrect,
          objective_total: otherEval.objectiveTotal,
          writing_score: otherEval.writingScore,
          writing_max_score: otherEval.writingMaxScore,
        })
        .eq("id", other.id);
    }
  }

  return NextResponse.json({
    submission: updated,
    assignment: { ...assignment, sections: updatedSections },
  });
}
