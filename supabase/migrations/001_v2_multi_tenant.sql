-- ============================================================================
-- LexisForge v2.0 — Migration 001: Multi-Tenant SaaS & PostgreSQL RLS
-- Idempotent migration: safe to run on existing v1 or fresh databases.
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Organizations (Isolated Teacher / Academy Workspaces)
create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text unique not null,
  plan text not null default 'free' check (plan in ('free', 'pro', 'enterprise')),
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_organizations_slug on public.organizations (slug);

-- 2. Organization Memberships (RBAC per Workspace)
create table if not exists public.org_members (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  org_role text not null check (org_role in ('owner', 'tutor', 'teaching_assistant', 'student')),
  joined_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

create index if not exists idx_org_members_user on public.org_members (user_id);
create index if not exists idx_org_members_org_role on public.org_members (org_id, org_role);

-- 3. Add tenant scope (org_id) & class invite codes to existing tables
alter table public.classes
  add column if not exists org_id uuid references public.organizations(id) on delete cascade;
alter table public.classes
  add column if not exists invite_code text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'classes_invite_code_key'
  ) then
    alter table public.classes add constraint classes_invite_code_key unique (invite_code);
  end if;
end $$;

alter table public.assignments
  add column if not exists org_id uuid references public.organizations(id) on delete cascade;

alter table public.teaching_sessions
  add column if not exists org_id uuid references public.organizations(id) on delete cascade;

alter table public.vocabulary_items
  add column if not exists org_id uuid references public.organizations(id) on delete cascade;

create index if not exists idx_classes_org on public.classes (org_id);
create index if not exists idx_classes_invite_code on public.classes (upper(invite_code));
create index if not exists idx_assignments_org on public.assignments (org_id);
create index if not exists idx_teaching_sessions_org on public.teaching_sessions (org_id);
create index if not exists idx_vocabulary_items_org on public.vocabulary_items (org_id);

-- 4. Helper for DB-level Multi-Tenant RLS
create or replace function public.current_org_id()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('app.current_org_id', true), '')::uuid;
$$;

alter table public.organizations enable row level security;
alter table public.org_members enable row level security;

-- Tenant isolation policies (enforced for non-service-role DB sessions)
drop policy if exists organizations_tenant_isolation on public.organizations;
create policy organizations_tenant_isolation on public.organizations
  for all
  using (id = public.current_org_id());

drop policy if exists org_members_tenant_isolation on public.org_members;
create policy org_members_tenant_isolation on public.org_members
  for all
  using (org_id = public.current_org_id());

drop policy if exists classes_tenant_isolation on public.classes;
create policy classes_tenant_isolation on public.classes
  for all
  using (org_id = public.current_org_id());

drop policy if exists assignments_tenant_isolation on public.assignments;
create policy assignments_tenant_isolation on public.assignments
  for all
  using (org_id = public.current_org_id());

drop policy if exists teaching_sessions_tenant_isolation on public.teaching_sessions;
create policy teaching_sessions_tenant_isolation on public.teaching_sessions
  for all
  using (org_id = public.current_org_id());

drop policy if exists vocabulary_items_tenant_isolation on public.vocabulary_items;
create policy vocabulary_items_tenant_isolation on public.vocabulary_items
  for all
  using (org_id = public.current_org_id());

-- 5. Idempotent backfill for existing v1 rows (attaches orphaned records to a Default Workspace)
do $$
declare
  v_default_org uuid;
  v_first_tutor uuid;
  v_cls record;
  v_code text;
begin
  select id into v_first_tutor from public.users where role = 'tutor' order by created_at asc limit 1;

  if exists (select 1 from public.users) then
    select id into v_default_org from public.organizations order by created_at asc limit 1;

    if v_default_org is null then
      insert into public.organizations (name, slug, plan, created_by)
      values ('Default Workspace', 'default-workspace', 'free', v_first_tutor)
      returning id into v_default_org;
    end if;

    insert into public.org_members (org_id, user_id, org_role)
    select
      v_default_org,
      u.id,
      case
        when u.id = v_first_tutor then 'owner'
        when u.role = 'tutor' then 'tutor'
        else 'student'
      end
    from public.users u
    on conflict (org_id, user_id) do nothing;

    update public.classes set org_id = v_default_org where org_id is null;
    update public.assignments set org_id = v_default_org where org_id is null;
    update public.teaching_sessions set org_id = v_default_org where org_id is null;
    update public.vocabulary_items set org_id = v_default_org where org_id is null;

    for v_cls in select id from public.classes where invite_code is null loop
      v_code := 'LEXIS-' || upper(substr(md5(random()::text || v_cls.id::text), 1, 4));
      update public.classes set invite_code = v_code where id = v_cls.id;
    end loop;
  end if;
end $$;
