import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { extractFsrsCard, FsrsRating, scheduleFsrsReview } from "@/lib/fsrs";
import { canTutorManageStudent, isSchemaUpgradePending } from "@/lib/tenant";
import { getSupabaseAdmin } from "@/lib/supabase";
import {
  decodeVocabularyUnit,
  encodeNotesWithUnit,
  isMissingUnitColumn,
  PatchVocabularySchema,
  VOCAB_SELECT_BASE,
  VOCAB_SELECT_FSRS,
  VOCAB_SELECT_FSRS_WITH_UNIT,
  VOCAB_SELECT_WITH_UNIT,
} from "@/lib/vocabulary";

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
  if (parsed.data.unit_name !== undefined) updates.unit_name = parsed.data.unit_name;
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

  const runUpdate = async (patch: Record<string, unknown>, cols: string) =>
    supabase
      .from("vocabulary_items")
      .update(patch)
      .eq("id", vocabId)
      .eq("student_id", id)
      .select(cols)
      .maybeSingle();

  let { data: item, error } = await runUpdate(updates, VOCAB_SELECT_FSRS_WITH_UNIT);

  if (error && (isSchemaUpgradePending(error) || isMissingUnitColumn(error))) {
    let encodedFallbackNotes: string | undefined;
    const ensureNotes = async () => {
      if (encodedFallbackNotes !== undefined) return encodedFallbackNotes;
      if (parsed.data.notes === undefined && parsed.data.unit_name === undefined) return undefined;
      const { data: existing } = await supabase
        .from("vocabulary_items")
        .select("notes")
        .eq("id", vocabId)
        .eq("student_id", id)
        .maybeSingle();
      if (!existing) return null;
      const prev = decodeVocabularyUnit(existing);
      const nextNotes = parsed.data.notes !== undefined ? parsed.data.notes : prev.notes;
      const nextUnit =
        parsed.data.unit_name !== undefined ? parsed.data.unit_name : prev.unit_name;
      encodedFallbackNotes = encodeNotesWithUnit(nextNotes, nextUnit);
      return encodedFallbackNotes;
    };

    const noUnitUpdates: Record<string, unknown> = { ...updates };
    delete noUnitUpdates.unit_name;
    const noFsrsUpdates: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(updates)) {
      if (!k.startsWith("fsrs_")) noFsrsUpdates[k] = v;
    }
    if (computedMastered !== undefined) noFsrsUpdates.mastered = computedMastered;

    const merged = await ensureNotes();
    if (merged === null) {
      return NextResponse.json({ error: "Vocabulary item not found." }, { status: 404 });
    }
    if (merged !== undefined) noUnitUpdates.notes = merged;

    const tryFsrsBase = await runUpdate(noUnitUpdates, VOCAB_SELECT_FSRS);
    if (!tryFsrsBase.error) {
      item = tryFsrsBase.data as typeof item;
      error = null;
    } else {
      const tryUnitBase = await runUpdate(noFsrsUpdates, VOCAB_SELECT_WITH_UNIT);
      if (!tryUnitBase.error) {
        item = tryUnitBase.data as typeof item;
        error = null;
      } else {
        const baseOnly: Record<string, unknown> = { ...noFsrsUpdates };
        delete baseOnly.unit_name;
        if (merged !== undefined) baseOnly.notes = merged;
        const retry = await runUpdate(baseOnly, VOCAB_SELECT_BASE);
        item = retry.data as typeof item;
        error = retry.error;
      }
    }
  }

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!item) {
    return NextResponse.json({ error: "Vocabulary item not found." }, { status: 404 });
  }

  const typedItem = item as unknown as Record<string, unknown> & { assignment_id?: string | null; unit_name?: string | null; notes?: string | null };
  let assignmentTitle: string | null = null;
  if (typedItem.assignment_id) {
    const { data: assign } = await supabase
      .from("assignments")
      .select("title")
      .eq("id", typedItem.assignment_id)
      .maybeSingle();
    assignmentTitle = assign?.title ?? null;
  }

  return NextResponse.json({ item: { ...decodeVocabularyUnit(typedItem), assignmentTitle } });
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
