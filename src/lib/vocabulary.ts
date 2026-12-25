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
  mastered boolean not null default false,
  created_by_role text not null default 'tutor' check (created_by_role in ('tutor', 'student')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_vocabulary_items_student_created
  on public.vocabulary_items (student_id, created_at desc);

drop trigger if exists trg_vocabulary_items_updated_at on public.vocabulary_items;
create trigger trg_vocabulary_items_updated_at
  before update on public.vocabulary_items
  for each row execute function public.set_updated_at();`;

export function isMissingVocabularyTable(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST205" ||
    error.code === "42P01" ||
    /vocabulary_items/i.test(error.message ?? "")
  );
}

export const CreateVocabularySchema = z.object({
  word: z.string().trim().min(1, "Word or phrase is required").max(200),
  part_of_speech: z.string().trim().max(60).optional().default(""),
  meaning: z.string().trim().max(500).optional().default(""),
  example: z.string().trim().max(600).optional().default(""),
  notes: z.string().trim().max(600).optional().default(""),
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
  mastered: z.boolean().optional(),
  assignmentId: z.string().uuid().nullable().optional(),
  fsrsRating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
});

export const VOCAB_SELECT_BASE =
  "id, student_id, assignment_id, question_id, word, part_of_speech, meaning, example, notes, mastered, created_by_role, created_at, updated_at";

export const VOCAB_SELECT_FSRS =
  "id, student_id, assignment_id, question_id, word, part_of_speech, meaning, example, notes, mastered, fsrs_stability, fsrs_difficulty, fsrs_elapsed_days, fsrs_scheduled_days, fsrs_reps, fsrs_lapses, fsrs_state, fsrs_due_at, fsrs_last_review_at, created_by_role, created_at, updated_at";
