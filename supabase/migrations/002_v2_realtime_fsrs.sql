-- ============================================================================
-- LexisForge v2.0 — Migration 002: Realtime Live Classroom & FSRS-4.5 Engine
-- Idempotent migration: safe to run multiple times.
-- ============================================================================

-- 1. Add FSRS-4.5 spaced repetition columns to vocabulary_items
alter table public.vocabulary_items
  add column if not exists fsrs_stability numeric not null default 0;
alter table public.vocabulary_items
  add column if not exists fsrs_difficulty numeric not null default 0;
alter table public.vocabulary_items
  add column if not exists fsrs_elapsed_days int not null default 0;
alter table public.vocabulary_items
  add column if not exists fsrs_scheduled_days int not null default 0;
alter table public.vocabulary_items
  add column if not exists fsrs_reps int not null default 0;
alter table public.vocabulary_items
  add column if not exists fsrs_lapses int not null default 0;
alter table public.vocabulary_items
  add column if not exists fsrs_state text not null default 'new';
alter table public.vocabulary_items
  add column if not exists fsrs_due_at timestamptz not null default now();
alter table public.vocabulary_items
  add column if not exists fsrs_last_review_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'vocabulary_items_fsrs_state_check'
  ) then
    alter table public.vocabulary_items
      add constraint vocabulary_items_fsrs_state_check
      check (fsrs_state in ('new', 'learning', 'review', 'relearning'));
  end if;
end $$;

create index if not exists idx_vocabulary_items_student_due
  on public.vocabulary_items (student_id, fsrs_due_at asc);

-- 2. Live Exam Proctor Sessions (heartbeat + remote tutor commands)
create table if not exists public.proctor_sessions (
  submission_id uuid primary key references public.submissions(id) on delete cascade,
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  student_id uuid not null references public.users(id) on delete cascade,
  org_id uuid references public.organizations(id) on delete cascade,
  current_section_index int not null default 0,
  answered_count int not null default 0,
  total_count int not null default 0,
  is_locked boolean not null default false,
  extra_minutes int not null default 0,
  force_submit_requested boolean not null default false,
  tutor_notice text not null default '',
  last_heartbeat_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_proctor_sessions_assignment
  on public.proctor_sessions (assignment_id, last_heartbeat_at desc);

drop trigger if exists trg_proctor_sessions_updated_at on public.proctor_sessions;
create trigger trg_proctor_sessions_updated_at
  before update on public.proctor_sessions
  for each row execute function public.set_updated_at();

alter table public.proctor_sessions enable row level security;

drop policy if exists proctor_sessions_tenant_isolation on public.proctor_sessions;
create policy proctor_sessions_tenant_isolation on public.proctor_sessions
  for all
  using (org_id = public.current_org_id());

-- 3. Live Co-Review States (synchronized tutor -> student review cursor)
create table if not exists public.live_review_states (
  submission_id uuid primary key references public.submissions(id) on delete cascade,
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  org_id uuid references public.organizations(id) on delete cascade,
  is_live boolean not null default false,
  active_section_index int not null default 0,
  focused_question_id text,
  tutor_note text not null default '',
  grading_snapshot jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_live_review_states_assignment
  on public.live_review_states (assignment_id);

drop trigger if exists trg_live_review_states_updated_at on public.live_review_states;
create trigger trg_live_review_states_updated_at
  before update on public.live_review_states
  for each row execute function public.set_updated_at();

alter table public.live_review_states enable row level security;

drop policy if exists live_review_states_tenant_isolation on public.live_review_states;
create policy live_review_states_tenant_isolation on public.live_review_states
  for all
  using (org_id = public.current_org_id());
