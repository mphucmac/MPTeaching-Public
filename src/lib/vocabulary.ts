import { z } from "zod";

export const VOCABULARY_MIGRATION_SQL = `create table if not exists public.vocabulary_items (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.users(id) on delete cascade,
  assignment_id uuid references public.assignments(id) on delete set null,
  question_id text,
  word text not null,
  part_of_speech text not null default '',
  meaning text not null default '',
  example text not null default '',
  notes text not null default '',
  unit_name text not null default '',
  mastered boolean not null default false,
  created_by_role text not null default 'tutor' check (created_by_role in ('tutor', 'student')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.vocabulary_items
  add column if not exists unit_name text not null default '';

create index if not exists idx_vocabulary_items_student_created
  on public.vocabulary_items (student_id, created_at desc);

create index if not exists idx_vocabulary_items_student_unit
  on public.vocabulary_items (student_id, unit_name);

drop trigger if exists trg_vocabulary_items_updated_at on public.vocabulary_items;
create trigger trg_vocabulary_items_updated_at
  before update on public.vocabulary_items
  for each row execute function public.set_updated_at();`;

export const UNIT_TAG_PREFIX = "[[UNIT:";
export const UNIT_TAG_REGEX = /^\[\[UNIT:([^\]]+)\]\]\s*/;

export function isMissingVocabularyTable(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST205" ||
    error.code === "42P01" ||
    (/vocabulary_items/i.test(error.message ?? "") && !/unit_name/i.test(error.message ?? ""))
  );
}

export function isMissingUnitColumn(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const msg = error.message ?? "";
  return (
    (error.code === "42703" || error.code === "PGRST204") &&
    /unit_name/i.test(msg)
  ) || /column\s+.*unit_name.*does not exist/i.test(msg) || /Could not find the 'unit_name' column/i.test(msg);
}

export function stripUnitTag(notes: string | null | undefined): string {
  return (notes ?? "").replace(UNIT_TAG_REGEX, "").trim();
}

export function sanitizeUnitName(unitName: string | null | undefined): string {
  return (unitName ?? "").replace(/[\[\]]/g, "").trim().slice(0, 120);
}

export function encodeNotesWithUnit(
  notes: string | null | undefined,
  unitName: string | null | undefined
): string {
  const cleanNotes = stripUnitTag(notes);
  const cleanUnit = sanitizeUnitName(unitName);
  if (!cleanUnit) return cleanNotes;
  return cleanNotes
    ? `${UNIT_TAG_PREFIX}${cleanUnit}]] ${cleanNotes}`
    : `${UNIT_TAG_PREFIX}${cleanUnit}]]`;
}

export function decodeVocabularyUnit<
  T extends { unit_name?: string | null; notes?: string | null }
>(row: T): Omit<T, "unit_name" | "notes"> & { unit_name: string; notes: string } {
  const rawNotes = row.notes ?? "";
  const colUnit = (row.unit_name ?? "").trim();
  const match = rawNotes.match(UNIT_TAG_REGEX);
  const tagUnit = match?.[1]?.trim() ?? "";
  const cleanNotes = match ? rawNotes.replace(UNIT_TAG_REGEX, "").trim() : rawNotes;
  return {
    ...row,
    unit_name: colUnit || tagUnit,
    notes: cleanNotes,
  };
}

export const CreateVocabularySchema = z.object({
  word: z.string().trim().min(1, "Word or phrase is required").max(200),
  part_of_speech: z.string().trim().max(60).optional().default(""),
  meaning: z.string().trim().max(500).optional().default(""),
  example: z.string().trim().max(600).optional().default(""),
  notes: z.string().trim().max(600).optional().default(""),
  unit_name: z.string().trim().max(120).optional().default(""),
  assignmentId: z.string().uuid().nullable().optional(),
  questionId: z.string().max(100).nullable().optional(),
});

// NO .default(...) values on Patch schema so partial updates never wipe existing fields!
export const PatchVocabularySchema = z.object({
  word: z.string().trim().min(1, "Word or phrase is required").max(200).optional(),
  part_of_speech: z.string().trim().max(60).optional(),
  meaning: z.string().trim().max(500).optional(),
  example: z.string().trim().max(600).optional(),
  notes: z.string().trim().max(600).optional(),
  unit_name: z.string().trim().max(120).optional(),
  mastered: z.boolean().optional(),
  assignmentId: z.string().uuid().nullable().optional(),
  fsrsRating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
});

export const VOCAB_SELECT_BASE =
  "id, student_id, assignment_id, question_id, word, part_of_speech, meaning, example, notes, mastered, created_by_role, created_at, updated_at";

export const VOCAB_SELECT_WITH_UNIT =
  "id, student_id, assignment_id, question_id, word, part_of_speech, meaning, example, notes, unit_name, mastered, created_by_role, created_at, updated_at";

export const VOCAB_SELECT_FSRS =
  "id, student_id, assignment_id, question_id, word, part_of_speech, meaning, example, notes, mastered, fsrs_stability, fsrs_difficulty, fsrs_elapsed_days, fsrs_scheduled_days, fsrs_reps, fsrs_lapses, fsrs_state, fsrs_due_at, fsrs_last_review_at, created_by_role, created_at, updated_at";

export const VOCAB_SELECT_FSRS_WITH_UNIT =
  "id, student_id, assignment_id, question_id, word, part_of_speech, meaning, example, notes, unit_name, mastered, fsrs_stability, fsrs_difficulty, fsrs_elapsed_days, fsrs_scheduled_days, fsrs_reps, fsrs_lapses, fsrs_state, fsrs_due_at, fsrs_last_review_at, created_by_role, created_at, updated_at";
