import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { evaluateSubmission } from "@/lib/grading";
import { getSupabaseAdmin } from "@/lib/supabase";
import {
  AnswerMap,
  ExamQuestion,
  ExamSection,
  GradingMap,
  SubmissionRecord,
} from "@/types/exam";

const CheckSectionSchema = z.object({
  sectionId: z.string().min(1),
  answers: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("student");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const body = await req.json().catch(() => null);
  const parsed = CheckSectionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid section check payload." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: sub, error: sErr } = await supabase
    .from("submissions")
    .select("*")
    .eq("id", id)
    .eq("student_id", auth.user.id)
    .maybeSingle();

  if (sErr || !sub) {
    return NextResponse.json({ error: "Submission not found." }, { status: 404 });
  }

  const { data: assignment, error: aErr } = await supabase
    .from("assignments")
    .select("id, show_results, strict_exam_mode, sections")
    .eq("id", sub.assignment_id)
    .maybeSingle();

  if (aErr || !assignment) {
    return NextResponse.json({ error: "Assignment not found." }, { status: 404 });
  }

  // SECURITY: Never reveal answer keys if tutor hid results or in strict exam mode
  if (!assignment.show_results || assignment.strict_exam_mode) {
    return NextResponse.json(
      { error: "Instant section checking is disabled for this assignment." },
      { status: 403 }
    );
  }

  const sections = (assignment.sections ?? []) as ExamSection[];
  const targetSection = sections.find((s) => s.id === parsed.data.sectionId);
  if (!targetSection) {
    return NextResponse.json({ error: "Section not found." }, { status: 404 });
  }

  const currentSub = sub as SubmissionRecord;
  const mergedAnswers: AnswerMap = {
    ...(currentSub.answers ?? {}),
    ...((parsed.data.answers ?? {}) as AnswerMap),
  };

  const evaluated = evaluateSubmission(
    [targetSection],
    mergedAnswers,
    currentSub.grading ?? {}
  );

  const sectionGrading: GradingMap = {};
  const revealedQuestions: Record<string, Partial<ExamQuestion>> = {};
  for (const q of targetSection.questions) {
    if (evaluated.grading[q.id]) {
      sectionGrading[q.id] = evaluated.grading[q.id];
    }
    revealedQuestions[q.id] = {
      correctAnswer: q.correctAnswer,
      expectedErrors: q.expectedErrors,
      sampleAnswer: q.sampleAnswer,
      explanation: q.explanation,
    };
  }

  const mergedGrading: GradingMap = {
    ...(currentSub.grading ?? {}),
    ...sectionGrading,
  };

  // Persist answers + section grading without finalizing the overall submission
  const { error: uErr } = await supabase
    .from("submissions")
    .update({
      answers: mergedAnswers,
      grading: mergedGrading,
    })
    .eq("id", currentSub.id)
    .eq("student_id", auth.user.id);

  if (uErr) {
    return NextResponse.json({ error: uErr.message }, { status: 500 });
  }

  return NextResponse.json({
    sectionId: targetSection.id,
    sectionGrading,
    revealedQuestions,
    correctCount: evaluated.objectiveCorrect,
    totalCount: evaluated.objectiveTotal,
  });
}
