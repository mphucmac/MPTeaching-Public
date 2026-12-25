-- ============================================================================
-- LexisForge v2.0 — Migration 003: Async AI Jobs & pgvector Question Bank
-- Idempotent migration: safe to run multiple times.
-- ============================================================================

create extension if not exists vector;

-- 1. Async AI Background Job Queue
create table if not exists public.ai_jobs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations(id) on delete cascade,
  created_by uuid references public.users(id) on delete set null,
  job_type text not null check (job_type in ('parse_document', 'grade_writing', 'sync_audio', 'embed_bank')),
  status text not null default 'queued' check (status in ('queued', 'processing', 'completed', 'failed')),
  progress int not null default 0 check (progress between 0 and 100),
  stage text not null default 'Queued',
  input_meta jsonb not null default '{}'::jsonb,
  result jsonb,
  error_message text,
  attempts int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ai_jobs_org_created
  on public.ai_jobs (org_id, created_at desc);
create index if not exists idx_ai_jobs_status
  on public.ai_jobs (status, created_at asc);

drop trigger if exists trg_ai_jobs_updated_at on public.ai_jobs;
create trigger trg_ai_jobs_updated_at
  before update on public.ai_jobs
  for each row execute function public.set_updated_at();

alter table public.ai_jobs enable row level security;

drop policy if exists ai_jobs_tenant_isolation on public.ai_jobs;
create policy ai_jobs_tenant_isolation on public.ai_jobs
  for all
  using (org_id = public.current_org_id());

-- 2. Reusable Question Bank with 768-dim pgvector semantic embeddings
create table if not exists public.question_bank_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations(id) on delete cascade,
  created_by uuid references public.users(id) on delete set null,
  title text not null,
  category text not null,
  cefr_level text not null default 'C1',
  tags text[] not null default '{}'::text[],
  section_payload jsonb not null,
  source_text text not null default '',
  is_public boolean not null default false,
  embedding vector(768),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_question_bank_org_cat
  on public.question_bank_items (org_id, category);
create index if not exists idx_question_bank_tags
  on public.question_bank_items using gin (tags);
create index if not exists idx_question_bank_embedding
  on public.question_bank_items using hnsw (embedding vector_cosine_ops);

drop trigger if exists trg_question_bank_updated_at on public.question_bank_items;
create trigger trg_question_bank_updated_at
  before update on public.question_bank_items
  for each row execute function public.set_updated_at();

alter table public.question_bank_items enable row level security;

drop policy if exists question_bank_tenant_isolation on public.question_bank_items;
create policy question_bank_tenant_isolation on public.question_bank_items
  for all
  using (org_id = public.current_org_id() or is_public = true);

-- 3. Semantic Duplicate Detection RPC (Cosine Similarity via pgvector)
create or replace function public.match_question_bank(
  query_embedding vector(768),
  match_org_id uuid,
  match_threshold float default 0.80,
  match_count int default 5
)
returns table (
  id uuid,
  title text,
  category text,
  cefr_level text,
  tags text[],
  similarity float
)
language sql
stable
as $$
  select
    q.id,
    q.title,
    q.category,
    q.cefr_level,
    q.tags,
    (1 - (q.embedding <=> query_embedding))::float as similarity
  from public.question_bank_items q
  where q.embedding is not null
    and (q.org_id = match_org_id or q.is_public = true)
    and (1 - (q.embedding <=> query_embedding)) >= match_threshold
  order by q.embedding <=> query_embedding asc
  limit match_count;
$$;
