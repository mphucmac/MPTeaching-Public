export const TEACHING_SESSIONS_MIGRATION_SQL = `create table if not exists public.teaching_sessions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.users(id) on delete cascade,
  session_date date not null default current_date,
  assignment_id uuid references public.assignments(id) on delete set null,
  notes text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_teaching_sessions_student_date
  on public.teaching_sessions (student_id, session_date desc);`;

export function isMissingTeachingSessionsTable(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST205" ||
    error.code === "42P01" ||
    /teaching_sessions/i.test(error.message ?? "")
  );
}

const VIETNAM_OFFSET_MS = 7 * 3600 * 1000;

export function getCurrentVietnamYearMonth(): string {
  return new Date(Date.now() + VIETNAM_OFFSET_MS).toISOString().slice(0, 7);
}

export function getTodayVietnamDate(): string {
  return new Date(Date.now() + VIETNAM_OFFSET_MS).toISOString().slice(0, 10);
}

export function getMonthDateRange(ym: string | null | undefined): {
  month: string;
  start: string;
  nextStart: string;
} {
  const valid =
    typeof ym === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(ym)
      ? ym
      : getCurrentVietnamYearMonth();
  const [yearStr, monthStr] = valid.split("-");
  const year = Number(yearStr);
  const monthNum = Number(monthStr);
  const nextYear = monthNum === 12 ? year + 1 : year;
  const nextMonth = monthNum === 12 ? 1 : monthNum + 1;
  return {
    month: valid,
    start: `${valid}-01`,
    nextStart: `${nextYear}-${String(nextMonth).padStart(2, "0")}-01`,
  };
}
