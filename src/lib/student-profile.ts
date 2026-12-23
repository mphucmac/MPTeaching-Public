import { z } from "zod";

export const STUDENT_PROFILES_MIGRATION_SQL = `create table if not exists public.student_profiles (
  student_id uuid primary key references public.users(id) on delete cascade,
  private_notes text not null default '',
  schedule_note text not null default '',
  tuition_rate int not null default 0,
  currency text not null default 'VND',
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_student_profiles_updated_at on public.student_profiles;
create trigger trg_student_profiles_updated_at
  before update on public.student_profiles
  for each row execute function public.set_updated_at();

alter table public.student_profiles enable row level security;`;

export function isMissingStudentProfilesTable(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST205" ||
    error.code === "42P01" ||
    /student_profiles/i.test(error.message ?? "")
  );
}

// NO .default(...) values so partial PATCH updates never wipe existing fields
export const PatchStudentProfileSchema = z.object({
  private_notes: z.string().max(4000).optional(),
  schedule_note: z.string().max(300).optional(),
  tuition_rate: z.number().int().min(0).max(100_000_000).optional(),
  currency: z.string().trim().min(1).max(10).optional(),
});

export function formatCurrency(amount: number, currency = "VND"): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `${safe.toLocaleString("en-US")} ${currency}`;
}
