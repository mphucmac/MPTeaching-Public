-- ============================================================================
-- MPTeaching — Supabase Database Schema (Idempotent)
-- Paste and run this entire script in Supabase Dashboard -> SQL Editor.
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Users (Custom username + password auth managed by Tutor)
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  username text unique not null,
  full_name text not null,
  password_hash text not null,
  role text not null check (role in ('tutor', 'student')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_users_role on public.users (role);
create index if not exists idx_users_username_lower on public.users (lower(username));

-- 2. Classes / Groups
create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text default '',
  created_at timestamptz not null default now()
);

-- 3. Class Members
create table if not exists public.class_members (
  class_id uuid not null references public.classes(id) on delete cascade,
  student_id uuid not null references public.users(id) on delete cascade,
  primary key (class_id, student_id)
);

create index if not exists idx_class_members_student on public.class_members (student_id);

-- 4. Assignments (Homework & Strict Exams)
create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  mode text not null default 'homework' check (mode in ('homework', 'exam')),
  status text not null default 'draft' check (status in ('draft', 'published')),
  show_results boolean not null default false,
  allow_resubmit boolean not null default true,
  due_at timestamptz,
  time_limit_minutes int,
  strict_exam_mode boolean not null default false,
  max_violations int default 3,
  sections jsonb not null default '[]'::jsonb,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_assignments_status on public.assignments (status);
create index if not exists idx_assignments_created_at on public.assignments (created_at desc);

-- 5. Assignment Targets (Assign to Classes and/or Individual Students)
create table if not exists public.assignment_targets (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  class_id uuid references public.classes(id) on delete cascade,
  student_id uuid references public.users(id) on delete cascade,
  constraint exactly_one_target check (
    (class_id is not null and student_id is null) or
    (class_id is null and student_id is not null)
  )
);

create index if not exists idx_targets_assignment on public.assignment_targets (assignment_id);
create index if not exists idx_targets_class on public.assignment_targets (class_id);
create index if not exists idx_targets_student on public.assignment_targets (student_id);

-- 6. Student Submissions (Drafts, Submitted Attempts, Grades, Integrity Violations)
create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  student_id uuid not null references public.users(id) on delete cascade,
  attempt_number int not null default 1,
  status text not null default 'in_progress' check (status in ('in_progress', 'submitted')),
  answers jsonb not null default '{}'::jsonb,
  highlights jsonb not null default '{}'::jsonb,
  grading jsonb not null default '{}'::jsonb,
  objective_correct int not null default 0,
  objective_total int not null default 0,
  writing_score numeric,
  writing_max_score numeric not null default 0,
  violations jsonb not null default '[]'::jsonb,
  violation_count int not null default 0,
  auto_submitted_reason text,
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (assignment_id, student_id, attempt_number)
);

create index if not exists idx_submissions_assignment on public.submissions (assignment_id);
create index if not exists idx_submissions_student on public.submissions (student_id);
create index if not exists idx_submissions_lookup on public.submissions (assignment_id, student_id, attempt_number desc);

-- Auto-update updated_at triggers
create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_assignments_updated_at on public.assignments;
create trigger trg_assignments_updated_at
  before update on public.assignments
  for each row execute function public.set_updated_at();

drop trigger if exists trg_submissions_updated_at on public.submissions;
create trigger trg_submissions_updated_at
  before update on public.submissions
  for each row execute function public.set_updated_at();

-- 7. Supabase Storage Bucket for Listening Audio (MP3/M4A/WAV/OGG)
-- Public read enables smooth HTML5 <audio> streaming/seeking.
-- Uploads are strictly gated through server-signed upload URLs for Tutors only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'audio',
  'audio',
  true,
  52428800,
  array['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/ogg']
)
on conflict (id) do nothing;

-- 8. Teaching Sessions Log (Monthly Taught Sessions Counter & Dates per Student)
create table if not exists public.teaching_sessions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.users(id) on delete cascade,
  session_date date not null default current_date,
  assignment_id uuid references public.assignments(id) on delete set null,
  notes text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_teaching_sessions_student_date
  on public.teaching_sessions (student_id, session_date desc);

-- 9. Vocabulary Notebook (Per-Student Word Bank across Sessions)
create table if not exists public.vocabulary_items (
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

create index if not exists idx_vocabulary_items_student_created
  on public.vocabulary_items (student_id, created_at desc);

create index if not exists idx_vocabulary_items_student_unit
  on public.vocabulary_items (student_id, unit_name);

drop trigger if exists trg_vocabulary_items_updated_at on public.vocabulary_items;
create trigger trg_vocabulary_items_updated_at
  before update on public.vocabulary_items
  for each row execute function public.set_updated_at();

-- 10. Row Level Security (Defense-in-Depth)
-- All app queries run server-side via SUPABASE_SERVICE_ROLE_KEY (which bypasses RLS).
-- Enabling RLS with no public policies blocks direct anon-key access via PostgREST.
alter table public.users enable row level security;
alter table public.classes enable row level security;
alter table public.class_members enable row level security;
alter table public.assignments enable row level security;
alter table public.assignment_targets enable row level security;
alter table public.submissions enable row level security;
alter table public.teaching_sessions enable row level security;
alter table public.vocabulary_items enable row level security;

-- 11. Student Profiles (Private Tutor Notes, Schedule & Tuition Rate — Tutor Only)
create table if not exists public.student_profiles (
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

alter table public.student_profiles enable row level security;
