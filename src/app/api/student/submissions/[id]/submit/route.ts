import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { evaluateSubmission } from "@/lib/grading";
import { getSupabaseAdmin } from "@/lib/supabase";
import { AnswerMap, ExamSection, HighlightMap } from "@/types/exam";

const SubmitSchema = z.object({
  answers: z.record(z.string(), z.unknown()).optional(),
  highlights: z.record(z.string(), z.unknown()).optional(),
  autoSubmittedReason: z.string().max(120).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("student");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const body = await req.json().catch(() => ({}));
  const parsed = SubmitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid submission payload." }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  const { data: sub } = await supabase
    .from("submissions")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!sub || sub.student_id !== auth.user.id) {
    return NextResponse.json({ error: "Submission not found." }, { status: 404 });
  }

  const { data: assignment } = await supabase
    .from("assignments")
    .select("sections, show_results")
    .eq("id", sub.assignment_id)
    .single();

  if (!assignment) {
    return NextResponse.json({ error: "Assignment not found." }, { status: 404 });
  }

  if (sub.status === "submitted") {
    return NextResponse.json({
      status: "submitted",
      showResults: Boolean(assignment.show_results),
    });
  }

  const finalAnswers = (parsed.data.answers ?? sub.answers ?? {}) as AnswerMap;
  const finalHighlights = (parsed.data.highlights ?? sub.highlights ?? {}) as HighlightMap;
  const sections = (assignment.sections ?? []) as ExamSection[];

  const evaluated = evaluateSubmission(sections, finalAnswers, {});
  const submittedAt = new Date().toISOString();

  const { error } = await supabase
    .from("submissions")
    .update({
      status: "submitted",
      answers: finalAnswers,
      highlights: finalHighlights,
      grading: evaluated.grading,
      objective_correct: evaluated.objectiveCorrect,
      objective_total: evaluated.objectiveTotal,
      writing_score: evaluated.writingScore,
      writing_max_score: evaluated.writingMaxScore,
      auto_submitted_reason: parsed.data.autoSubmittedReason || null,
      submitted_at: submittedAt,
    })
    .eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // STRICT SECURITY: If show_results is false, return ONLY status confirmation
  if (!assignment.show_results) {
    return NextResponse.json({
      status: "submitted",
      showResults: false,
      submittedAt,
    });
  }

  return NextResponse.json({
    status: "submitted",
    showResults: true,
    submittedAt,
    objectiveCorrect: evaluated.objectiveCorrect,
    objectiveTotal: evaluated.objectiveTotal,
    objectivePercent: evaluated.objectivePercent,
    writingScore: evaluated.writingScore,
    writingMaxScore: evaluated.writingMaxScore,
  });
}
