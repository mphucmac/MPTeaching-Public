import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { aiSyncAudioTranscript } from "@/lib/ai-engine-client";
import { requireRole } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";
import { assertOrgAccess } from "@/lib/tenant";
import { ExamSection } from "@/types/exam";

const SyncAudioSchema = z.object({
  sectionId: z.string().min(1),
  transcript: z.string().min(1, "Timestamped transcript is required."),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id: assignmentId } = await context.params;

  const body = await req.json().catch(() => null);
  const parsed = SyncAudioSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid sync payload." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: assign } = await supabase
    .from("assignments")
    .select("id, org_id, sections")
    .eq("id", assignmentId)
    .maybeSingle();

  if (!assign || !assertOrgAccess(auth.user, assign.org_id as string | null | undefined)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const sections = (assign.sections ?? []) as ExamSection[];
  const sec = sections.find((s) => s.id === parsed.data.sectionId);
  if (!sec) {
    return NextResponse.json({ error: "Section not found." }, { status: 404 });
  }

  const synced = await aiSyncAudioTranscript({
    transcriptText: parsed.data.transcript,
    questions: sec.questions.map((q) => ({
      id: q.id,
      number: q.number,
      prompt: q.prompt.replace(/<[^>]+>/g, " "),
      correct_answer: q.correctAnswer ?? "",
    })),
  });

  return NextResponse.json(synced);
}
