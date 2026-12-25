import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";
import { canTutorManageStudent, isSchemaUpgradePending } from "@/lib/tenant";
import {
  CreateVocabularySchema,
  isMissingVocabularyTable,
  VOCAB_SELECT_BASE,
  VOCAB_SELECT_FSRS,
} from "@/lib/vocabulary";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole("tutor");
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;
  if (!(await canTutorManageStudent(auth.user.orgId, id))) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  const assignmentId = req.nextUrl.searchParams.get("assignmentId");

  const supabase = getSupabaseAdmin();
  let query = supabase
    .from("vocabulary_items")
    .select(VOCAB_SELECT_FSRS)
    .eq("student_id", id)
    .order("created_at", { ascending: false });

  if (assignmentId) {
    query = query.eq("assignment_id", assignmentId);
  }

  let { data: rows, error } = await query;
  if (error && isSchemaUpgradePending(error) && !isMissingVocabularyTable(error)) {
    let fallbackQuery = supabase
      .from("vocabulary_items")
      .select(VOCAB_SELECT_BASE)
      .eq("student_id", id)
      .order("created_at", { ascending: false });
    if (assignmentId) fallbackQuery = fallbackQuery.eq("assignment_id", assignmentId);
    const fb = await fallbackQuery;
    rows = fb.data as typeof rows;
    error = fb.error;
  }

  if (error) {
    if (isMissingVocabularyTable(error)) {
      return NextResponse.json({ items: [], tableMissing: true });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const assignmentIds = Array.from(
    new Set(
      (rows ?? [])
        .map((r) => r.assignment_id)
        .filter((aid): aid is string => Boolean(aid))
    )
  );

  const titleMap = new Map<string, string>();
  if (assignmentIds.length > 0) {
    const { data: assigns } = await supabase
      .from("assignments")
      .select("id, title")
      .in("id", assignmentIds);
    for (const a of assigns ?? []) {
      titleMap.set(a.id, a.title);
    }
  }

  const items = (rows ?? []).map((r) => ({
    ...r,
    assignmentTitle: r.assignment_id ? titleMap.get(r.assignment_id) ?? null : null,
  }));

  return NextResponse.json({ items, tableMissing: false });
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
  const parsed = CreateVocabularySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid vocabulary entry." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: item, error } = await supabase
    .from("vocabulary_items")
    .insert({
      student_id: id,
      assignment_id: parsed.data.assignmentId || null,
      question_id: parsed.data.questionId || null,
      word: parsed.data.word,
      part_of_speech: parsed.data.part_of_speech,
      meaning: parsed.data.meaning,
      example: parsed.data.example,
      notes: parsed.data.notes,
      mastered: false,
      created_by_role: "tutor",
    })
    .select(
      "id, student_id, assignment_id, question_id, word, part_of_speech, meaning, example, notes, mastered, created_by_role, created_at, updated_at"
    )
    .single();

  if (error) {
    if (isMissingVocabularyTable(error)) {
      return NextResponse.json(
        {
          error:
            "Database table vocabulary_items is not created yet. Run the SQL snippet in Supabase SQL Editor.",
          tableMissing: true,
        },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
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

  return NextResponse.json(
    { item: { ...item, assignmentTitle } },
    { status: 201 }
  );
}
