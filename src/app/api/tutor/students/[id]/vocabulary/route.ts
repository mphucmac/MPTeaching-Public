import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";
import { canTutorManageStudent, isSchemaUpgradePending } from "@/lib/tenant";
import {
  CreateVocabularySchema,
  decodeVocabularyUnit,
  encodeNotesWithUnit,
  isMissingUnitColumn,
  isMissingVocabularyTable,
  VOCAB_SELECT_BASE,
  VOCAB_SELECT_FSRS,
  VOCAB_SELECT_FSRS_WITH_UNIT,
  VOCAB_SELECT_WITH_UNIT,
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
  const runSelect = async (cols: string) => {
    let q = supabase
      .from("vocabulary_items")
      .select(cols)
      .eq("student_id", id)
      .order("created_at", { ascending: false });
    if (assignmentId) q = q.eq("assignment_id", assignmentId);
    return q;
  };

  let { data: rows, error } = await runSelect(VOCAB_SELECT_FSRS_WITH_UNIT);
  if (error && !isMissingVocabularyTable(error) && (isSchemaUpgradePending(error) || isMissingUnitColumn(error))) {
    const tryFsrsBase = await runSelect(VOCAB_SELECT_FSRS);
    if (!tryFsrsBase.error) {
      rows = tryFsrsBase.data as typeof rows;
      error = null;
    } else {
      const tryUnitBase = await runSelect(VOCAB_SELECT_WITH_UNIT);
      if (!tryUnitBase.error) {
        rows = tryUnitBase.data as typeof rows;
        error = null;
      } else {
        const fb = await runSelect(VOCAB_SELECT_BASE);
        rows = fb.data as typeof rows;
        error = fb.error;
      }
    }
  }

  if (error) {
    if (isMissingVocabularyTable(error)) {
      return NextResponse.json({ items: [], tableMissing: true });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const typedRows = (rows ?? []) as unknown as Array<Record<string, unknown> & { assignment_id?: string | null; unit_name?: string | null; notes?: string | null }>;
  const assignmentIds = Array.from(
    new Set(
      typedRows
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

  const items = typedRows.map((r) => ({
    ...decodeVocabularyUnit(r),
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
  const baseInsert = {
    student_id: id,
    assignment_id: parsed.data.assignmentId || null,
    question_id: parsed.data.questionId || null,
    word: parsed.data.word,
    part_of_speech: parsed.data.part_of_speech,
    meaning: parsed.data.meaning,
    example: parsed.data.example,
    notes: parsed.data.notes,
    mastered: false,
    created_by_role: "tutor" as const,
  };

  let { data: item, error } = await supabase
    .from("vocabulary_items")
    .insert({ ...baseInsert, unit_name: parsed.data.unit_name })
    .select(VOCAB_SELECT_WITH_UNIT)
    .single();

  if (error && isMissingUnitColumn(error)) {
    const retry = await supabase
      .from("vocabulary_items")
      .insert({
        ...baseInsert,
        notes: encodeNotesWithUnit(parsed.data.notes, parsed.data.unit_name),
      })
      .select(VOCAB_SELECT_BASE)
      .single();
    item = retry.data as typeof item;
    error = retry.error;
  }

  if (error || !item) {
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
    return NextResponse.json({ error: error?.message || "Could not create vocabulary item." }, { status: 500 });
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
    { item: { ...decodeVocabularyUnit(item), assignmentTitle } },
    { status: 201 }
  );
}
