import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { aiGradeWriting } from "@/lib/ai-engine-client";
import { aiQuotaExceededResponse, consumeAiQuota } from "@/lib/ai-quota";
import { requireRole } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";
import { assertOrgAccess } from "@/lib/tenant";
import { suggestionsToInlineComments } from "@/lib/writing-grader";
import { AnswerMap, ExamSection, WritingAnswer } from "@/types/exam";

const AiGradeRequestSchema = z.object({
  questionId: z.string().min(1),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id: submissionId } = await context.params;

  const body = await req.json().catch(() => null);
  const parsed = AiGradeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "questionId is required." }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  const { data: sub } = await supabase
    .from("submissions")
    .select("id, assignment_id, answers")
    .eq("id", submissionId)
    .maybeSingle();
  if (!sub) {
    return NextResponse.json({ error: "Submission not found." }, { status: 404 });
  }

  const { data: assign } = await supabase
    .from("assignments")
    .select("id, org_id, sections")
    .eq("id", sub.assignment_id)
    .maybeSingle();
  if (!assign || !assertOrgAccess(auth.user, assign.org_id as string | null | undefined)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const sections = (assign.sections ?? []) as ExamSection[];
  let targetQ = null;
  for (const s of sections) {
    const hit = s.questions.find((q) => q.id === parsed.data.questionId);
    if (hit) {
      targetQ = hit;
      break;
    }
  }
  if (!targetQ || targetQ.type !== "paragraph_writing") {
    return NextResponse.json({ error: "Writing question not found." }, { status: 404 });
  }

  const ansMap = (sub.answers ?? {}) as AnswerMap;
  const rawVal = ansMap[targetQ.id];
  const essay =
    typeof rawVal === "string"
      ? rawVal
      : rawVal && typeof rawVal === "object" && !Array.isArray(rawVal)
      ? (rawVal as WritingAnswer).text || ""
      : "";

  if (!essay.trim()) {
    return NextResponse.json({ error: "Student essay is empty." }, { status: 400 });
  }

  const quota = await consumeAiQuota(auth.user.orgId ?? auth.user.id, "grade");
  if (!quota.allowed) {
    return aiQuotaExceededResponse(quota, "AI writing grading");
  }

  const rubric = await aiGradeWriting(
    targetQ.prompt.replace(/<[^>]+>/g, " ").trim(),
    essay,
    targetQ.maxScore ?? 10
  );
  const inlineComments = suggestionsToInlineComments(essay, rubric.inline_suggestions);

  return NextResponse.json({
    rubric,
    inlineComments,
  });
}
