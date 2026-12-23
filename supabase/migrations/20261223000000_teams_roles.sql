-- Teams update. Approved by the project owner for production on 2026-12-23.
-- Teams, roles, invites, shared workspaces, share links and a server-side audit log.
-- Additive only: the existing public.workspaces table (one private workspace per user) is untouched.
-- Written to run as a normal (non-superuser) Supabase role: no changes to the auth schema,
-- security-definer helpers pin search_path, and every table has RLS enabled.

create extension if not exists pgcrypto with schema extensions;

-- ── Roles ────────────────────────────────────────────────────────────────────
do $$ begin
  create type public.org_role as enum ('owner', 'admin', 'editor', 'reviewer', 'viewer');
exception when duplicate_object then null; end $$;

-- ── Organizations and members ────────────────────────────────────────────────
create table if not exists public.orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  created_by uuid not null references auth.users(id),
  settings jsonb not null default '{}'::jsonb,   -- locked fonts/colours, retention days, require_review
  created_at timestamptz not null default now()
);

create table if not exists public.org_members (
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null default '',               -- copied from the JWT at join time so the roster can show people
  role public.org_role not null default 'editor',
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index if not exists org_members_user_idx on public.org_members (user_id);

-- ── Helpers (security definer so policies don't recurse into org_members) ────
create or replace function public.org_role_of(target_org uuid)
returns public.org_role
language sql stable security definer set search_path = ''
as $$
  select role from public.org_members
  where org_id = target_org and user_id = (select auth.uid());
$$;

create or replace function public.org_can(target_org uuid, allowed public.org_role[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.org_role_of(target_org) = any (allowed), false);
$$;

revoke all on function public.org_role_of(uuid) from public;
revoke all on function public.org_can(uuid, public.org_role[]) from public;
grant execute on function public.org_role_of(uuid) to authenticated;
grant execute on function public.org_can(uuid, public.org_role[]) to authenticated;

-- ── Shared workspace data (same jsonb shape the app already syncs) ───────────
create table if not exists public.org_workspaces (
  org_id uuid primary key references public.orgs(id) on delete cascade,
  data jsonb not null default '{"profiles":[],"resumes":[],"audit":[]}'::jsonb,
  version integer not null default 0,            -- optimistic concurrency: client sends the version it read
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

-- ── Invites ──────────────────────────────────────────────────────────────────
create table if not exists public.org_invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  email text not null check (email = lower(email)),
  role public.org_role not null default 'editor' check (role <> 'owner'),
  token_hash text not null unique,               -- store a hash; the raw token only goes in the email link
  invited_by uuid not null references auth.users(id),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, email)
);

-- ── Share links (read-only, expiring, revocable) ─────────────────────────────
create table if not exists public.share_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  resume_id text not null,                        -- id inside org_workspaces.data
  token_hash text not null unique,
  snapshot jsonb not null,                        -- frozen copy, so later edits are not leaked
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

-- ── Audit log (append-only) ──────────────────────────────────────────────────
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.orgs(id) on delete cascade,
  actor uuid references auth.users(id),
  actor_email text,
  action text not null,
  target text,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_org_idx on public.audit_log (org_id, created_at desc);

-- ── Row level security ───────────────────────────────────────────────────────
alter table public.orgs           enable row level security;
alter table public.org_members    enable row level security;
alter table public.org_workspaces enable row level security;
alter table public.org_invites    enable row level security;
alter table public.share_links    enable row level security;
alter table public.audit_log      enable row level security;

-- orgs: members read; owner/admin rename; creating goes through create_org() below.
create policy "members read org" on public.orgs for select
  using (public.org_role_of(id) is not null);
create policy "admins update org" on public.orgs for update
  using (public.org_can(id, array['owner','admin']::public.org_role[]))
  with check (public.org_can(id, array['owner','admin']::public.org_role[]));
create policy "owner deletes org" on public.orgs for delete
  using (public.org_can(id, array['owner']::public.org_role[]));

-- members: everyone in the org sees the roster; only owner/admin change roles; anyone may leave.
create policy "members read roster" on public.org_members for select
  using (public.org_role_of(org_id) is not null);
create policy "admins change roles" on public.org_members for update
  using (public.org_can(org_id, array['owner','admin']::public.org_role[]) and role <> 'owner')
  with check (public.org_can(org_id, array['owner','admin']::public.org_role[]) and role <> 'owner');
create policy "admins remove or self leave" on public.org_members for delete
  using (role <> 'owner' and (user_id = (select auth.uid()) or public.org_can(org_id, array['owner','admin']::public.org_role[])));

-- shared workspace: everyone reads; owner/admin/editor/reviewer write (reviewers change status/comments;
-- reviewers are limited to review fields by save_org_workspace() below).
create policy "members read org workspace" on public.org_workspaces for select
  using (public.org_role_of(org_id) is not null);
-- No direct insert/update policy on purpose: writes go through save_org_workspace().

-- invites: owner/admin only. Accepting goes through accept_invite() below.
create policy "admins manage invites" on public.org_invites for all
  using (public.org_can(org_id, array['owner','admin']::public.org_role[]))
  with check (public.org_can(org_id, array['owner','admin']::public.org_role[]));

-- share links: members with edit rights manage; the public reads through get_shared_resume().
create policy "editors manage share links" on public.share_links for all
  using (public.org_can(org_id, array['owner','admin','editor']::public.org_role[]))
  with check (public.org_can(org_id, array['owner','admin','editor']::public.org_role[]));

-- audit log: owner/admin read; no insert/update/delete policy, so it is append-only via log_event().
create policy "admins read audit" on public.audit_log for select
  using (public.org_can(org_id, array['owner','admin']::public.org_role[]));

-- ── RPCs ─────────────────────────────────────────────────────────────────────
create or replace function public.log_event(target_org uuid, p_action text, p_target text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if public.org_role_of(target_org) is null then raise exception 'not a member'; end if;
  insert into public.audit_log (org_id, actor, actor_email, action, target)
  values (target_org, (select auth.uid()), lower(coalesce(auth.jwt() ->> 'email', '')), p_action, p_target);
end $$;

create or replace function public.create_org(p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  if (select auth.uid()) is null then raise exception 'sign in required'; end if;
  insert into public.orgs (name, created_by) values (p_name, (select auth.uid())) returning id into new_id;
  insert into public.org_members (org_id, user_id, role, email) values (new_id, (select auth.uid()), 'owner', lower(coalesce(auth.jwt() ->> 'email', '')));
  insert into public.org_workspaces (org_id) values (new_id);
  perform public.log_event(new_id, 'Created the organization', p_name);
  return new_id;
end $$;

-- Reviewers may change only review fields. This strips those fields so old and new can be compared.
create or replace function public.strip_review_fields(d jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(d, '{}'::jsonb) - 'audit' || jsonb_build_object('resumes', coalesce((
    select jsonb_agg(r - 'status' - 'statusNote' - 'statusAt' - 'comments' - 'versions' - 'updatedAt')
    from jsonb_array_elements(coalesce(d -> 'resumes', '[]'::jsonb)) r), '[]'::jsonb));
$$;

-- Optimistic-concurrency save. Returns the new version, or raises 'conflict' if someone saved first.
create or replace function public.save_org_workspace(target_org uuid, p_data jsonb, expected_version integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare r public.org_role; v integer; old jsonb;
begin
  r := public.org_role_of(target_org);
  if r is null or r = 'viewer' then raise exception 'not allowed'; end if;
  select data into old from public.org_workspaces where org_id = target_org;
  if r = 'reviewer' and public.strip_review_fields(old) is distinct from public.strip_review_fields(p_data) then
    raise exception 'reviewers can only change status, comments and versions';
  end if;
  update public.org_workspaces
     set data = p_data, version = version + 1, updated_by = (select auth.uid()), updated_at = now()
   where org_id = target_org and version = expected_version
   returning version into v;
  if v is null then raise exception 'conflict'; end if;
  return v;
end $$;

-- Creates an invite and returns the raw token once. Only its hash is stored.
create or replace function public.create_invite(target_org uuid, p_email text, p_role public.org_role)
returns text language plpgsql security definer set search_path = '' as $$
declare raw text;
begin
  if not public.org_can(target_org, array['owner','admin']::public.org_role[]) then raise exception 'not allowed'; end if;
  if p_role = 'owner' then raise exception 'cannot invite an owner'; end if;
  raw := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.org_invites (org_id, email, role, token_hash, invited_by)
  values (target_org, lower(trim(p_email)), p_role, encode(extensions.digest(raw, 'sha256'), 'hex'), (select auth.uid()))
  on conflict (org_id, email) do update
    set role = excluded.role, token_hash = excluded.token_hash, expires_at = now() + interval '7 days',
        accepted_at = null, invited_by = excluded.invited_by;
  perform public.log_event(target_org, 'Invited ' || lower(trim(p_email)), p_role::text);
  return raw;
end $$;

create or replace function public.create_share_link(target_org uuid, p_resume_id text, p_snapshot jsonb, p_days integer default 14)
returns text language plpgsql security definer set search_path = '' as $$
declare raw text;
begin
  if not public.org_can(target_org, array['owner','admin','editor']::public.org_role[]) then raise exception 'not allowed'; end if;
  raw := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.share_links (org_id, resume_id, token_hash, snapshot, expires_at, created_by)
  values (target_org, p_resume_id, encode(extensions.digest(raw, 'sha256'), 'hex'), p_snapshot,
          case when p_days is null then null else now() + make_interval(days => p_days) end, (select auth.uid()));
  perform public.log_event(target_org, 'Created a share link', p_resume_id);
  return raw;
end $$;

create or replace function public.revoke_share_link(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare o uuid;
begin
  select org_id into o from public.share_links where id = p_id;
  if o is null or not public.org_can(o, array['owner','admin','editor']::public.org_role[]) then raise exception 'not allowed'; end if;
  update public.share_links set revoked_at = now() where id = p_id;
  perform public.log_event(o, 'Revoked a share link', p_id::text);
end $$;

create or replace function public.accept_invite(p_token text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare inv public.org_invites;
begin
  select * into inv from public.org_invites
   where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
     and accepted_at is null and expires_at > now();
  if inv.id is null then raise exception 'invite is invalid or expired'; end if;
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> inv.email then raise exception 'invite is for a different email'; end if;
  insert into public.org_members (org_id, user_id, role, email) values (inv.org_id, (select auth.uid()), inv.role, inv.email)
    on conflict (org_id, user_id) do nothing;
  update public.org_invites set accepted_at = now() where id = inv.id;
  perform public.log_event(inv.org_id, 'Accepted an invite', inv.email);
  return inv.org_id;
end $$;

-- Public, token-based read for share links. Anonymous callers can only reach this function, never the table.
create or replace function public.get_shared_resume(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select snapshot from public.share_links
   where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
     and revoked_at is null and (expires_at is null or expires_at > now());
$$;

revoke all on function public.log_event(uuid, text, text) from public;
revoke all on function public.create_org(text) from public;
revoke all on function public.save_org_workspace(uuid, jsonb, integer) from public;
revoke all on function public.accept_invite(text) from public;
revoke all on function public.create_invite(uuid, text, public.org_role) from public;
revoke all on function public.create_share_link(uuid, text, jsonb, integer) from public;
revoke all on function public.revoke_share_link(uuid) from public;
revoke all on function public.strip_review_fields(jsonb) from public;
revoke all on function public.get_shared_resume(text) from public;
grant execute on function public.log_event(uuid, text, text) to authenticated;
grant execute on function public.create_org(text) to authenticated;
grant execute on function public.save_org_workspace(uuid, jsonb, integer) to authenticated;
grant execute on function public.accept_invite(text) to authenticated;
grant execute on function public.create_invite(uuid, text, public.org_role) to authenticated;
grant execute on function public.create_share_link(uuid, text, jsonb, integer) to authenticated;
grant execute on function public.revoke_share_link(uuid) to authenticated;
grant execute on function public.strip_review_fields(jsonb) to authenticated;
grant execute on function public.get_shared_resume(text) to anon, authenticated;

-- Open questions to settle before applying:
--  1. pgcrypto is created in the `extensions` schema above (a no-op if already enabled).
--  2. Existing users: personal workspaces stay in public.workspaces. Add an in-app "Move to a team" action
--     that copies data into org_workspaces rather than migrating anything automatically.
--  3. Invite emails need a sender (Supabase auth email or the existing server). Not part of this file.
--  4. Reviewer-only writes are enforced in save_org_workspace via strip_review_fields(). Test with a reviewer account.
