import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { extractFsrsCard, FsrsRating, scheduleFsrsReview } from "@/lib/fsrs";
import { canTutorManageStudent, isSchemaUpgradePending } from "@/lib/tenant";
import { getSupabaseAdmin } from "@/lib/supabase";
import { PatchVocabularySchema, VOCAB_SELECT_BASE, VOCAB_SELECT_FSRS } from "@/lib/vocabulary";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string; vocabId: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id, vocabId } = await context.params;
  if (!(await canTutorManageStudent(auth.user.orgId, id))) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = PatchVocabularySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid update." },
      { status: 400 }
    );
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.word !== undefined) updates.word = parsed.data.word;
  if (parsed.data.part_of_speech !== undefined)
    updates.part_of_speech = parsed.data.part_of_speech;
  if (parsed.data.meaning !== undefined) updates.meaning = parsed.data.meaning;
  if (parsed.data.example !== undefined) updates.example = parsed.data.example;
  if (parsed.data.notes !== undefined) updates.notes = parsed.data.notes;
  if (parsed.data.mastered !== undefined) updates.mastered = parsed.data.mastered;
  if (parsed.data.assignmentId !== undefined)
    updates.assignment_id = parsed.data.assignmentId;

  const supabase = getSupabaseAdmin();
  let computedMastered = parsed.data.mastered;
  if (parsed.data.fsrsRating !== undefined) {
    const { data: curr } = await supabase
      .from("vocabulary_items")
      .select("*")
      .eq("id", vocabId)
      .eq("student_id", id)
      .maybeSingle();
    if (!curr) {
      return NextResponse.json({ error: "Vocabulary item not found." }, { status: 404 });
    }
    const next = scheduleFsrsReview(
      extractFsrsCard(curr as Record<string, unknown>),
      parsed.data.fsrsRating as FsrsRating
    );
    computedMastered = next.state === "review" && next.scheduled_days >= 7;
    updates.fsrs_stability = next.stability;
    updates.fsrs_difficulty = next.difficulty;
    updates.fsrs_elapsed_days = next.elapsed_days;
    updates.fsrs_scheduled_days = next.scheduled_days;
    updates.fsrs_reps = next.reps;
    updates.fsrs_lapses = next.lapses;
    updates.fsrs_state = next.state;
    updates.fsrs_due_at = next.due_at;
    updates.fsrs_last_review_at = next.last_review_at;
    updates.mastered = computedMastered;
  }

  let { data: item, error } = await supabase
    .from("vocabulary_items")
    .update(updates)
    .eq("id", vocabId)
    .eq("student_id", id)
    .select(VOCAB_SELECT_FSRS)
    .maybeSingle();

  if (error && isSchemaUpgradePending(error)) {
    const baseUpdates: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(updates)) {
      if (!k.startsWith("fsrs_")) baseUpdates[k] = v;
    }
    if (computedMastered !== undefined) baseUpdates.mastered = computedMastered;
    const retry = await supabase
      .from("vocabulary_items")
      .update(baseUpdates)
      .eq("id", vocabId)
      .eq("student_id", id)
      .select(VOCAB_SELECT_BASE)
      .maybeSingle();
    item = retry.data as typeof item;
    error = retry.error;
  }

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!item) {
    return NextResponse.json({ error: "Vocabulary item not found." }, { status: 404 });
  }

  let assignmentTitle: string | null = null;
  if (item.assignment_id) {
    const { data: assign } = await supabase
      .from("assignments")
      .select("title")
      .eq("id", item.assignment_id)
      .maybeSingle();
    assignmentTitle = assign?.title ?? null;
  }

  return NextResponse.json({ item: { ...item, assignmentTitle } });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string; vocabId: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id, vocabId } = await context.params;
  if (!(await canTutorManageStudent(auth.user.orgId, id))) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from("vocabulary_items")
    .delete()
    .eq("id", vocabId)
    .eq("student_id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
