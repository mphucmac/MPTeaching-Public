import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";
import { PatchVocabularySchema } from "@/lib/vocabulary";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string; vocabId: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id, vocabId } = await context.params;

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
  const { data: item, error } = await supabase
    .from("vocabulary_items")
    .update(updates)
    .eq("id", vocabId)
    .eq("student_id", id)
    .select(
      "id, student_id, assignment_id, question_id, word, part_of_speech, meaning, example, notes, mastered, created_by_role, created_at, updated_at"
    )
    .maybeSingle();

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
