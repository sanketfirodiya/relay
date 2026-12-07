-- Relay: team API client — initial schema
-- Model: workspaces -> collections -> items (folders + requests), shared environments,
-- per-request revision history, comments. Live sync via Supabase Realtime.
-- Conflict handling: optimistic concurrency on `version` (client updates WHERE version = expected).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------------
create type public.workspace_role as enum ('viewer', 'editor', 'admin', 'owner');

create or replace function public.role_rank(r public.workspace_role)
returns int language sql immutable as $$
  select case r when 'viewer' then 1 when 'editor' then 2 when 'admin' then 3 when 'owner' then 4 end
$$;

-- ---------------------------------------------------------------------------
-- Profiles (mirror of auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, split_part(new.email, '@', 1))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Workspaces & membership
-- ---------------------------------------------------------------------------
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.workspace_role not null default 'editor',
  joined_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index on public.workspace_members (user_id);

create table public.workspace_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null,
  role public.workspace_role not null default 'editor' check (role <> 'owner'),
  invited_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  unique (workspace_id, email)
);
create index on public.workspace_invites (lower(email));

-- Membership check used by every RLS policy. SECURITY DEFINER avoids policy recursion.
create or replace function public.has_role(ws uuid, min_role public.workspace_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = ws
      and user_id = auth.uid()
      and public.role_rank(role) >= public.role_rank(min_role)
  )
$$;

-- Create a workspace and make the caller its owner in one step.
create or replace function public.create_workspace(ws_name text)
returns public.workspaces language plpgsql security definer set search_path = public as $$
declare ws public.workspaces;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  insert into public.workspaces (name, created_by) values (ws_name, auth.uid()) returning * into ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws.id, auth.uid(), 'owner');
  insert into public.environments (workspace_id, name) values (ws.id, 'Development');
  return ws;
end $$;

-- Called by the client after sign-in: joins every workspace the user's email was invited to.
create or replace function public.accept_pending_invites()
returns int language plpgsql security definer set search_path = public as $$
declare
  user_email text := lower(auth.jwt() ->> 'email');
  n int;
begin
  if auth.uid() is null or user_email is null then return 0; end if;

  insert into public.workspace_members (workspace_id, user_id, role)
  select workspace_id, auth.uid(), role
  from public.workspace_invites
  where lower(email) = user_email and accepted_at is null
  on conflict (workspace_id, user_id) do nothing;

  update public.workspace_invites
  set accepted_at = now()
  where lower(email) = user_email and accepted_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Collections, items (folders + requests), environments
-- ---------------------------------------------------------------------------
create table public.collections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null,
  description text not null default '',
  sort_order int not null default 0,
  version int not null default 1,
  created_by uuid references public.profiles (id) default auth.uid(),
  updated_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.collections (workspace_id);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  collection_id uuid not null references public.collections (id) on delete cascade,
  parent_id uuid references public.items (id) on delete cascade,
  kind text not null check (kind in ('folder', 'request')),
  name text not null,
  sort_order int not null default 0,
  -- request fields (ignored for folders)
  method text not null default 'GET',
  url text not null default '',
  params jsonb not null default '[]'::jsonb,   -- [{key, value, enabled}]
  headers jsonb not null default '[]'::jsonb,  -- [{key, value, enabled}]
  body jsonb not null default '{"mode":"none","raw":""}'::jsonb,
  auth jsonb not null default '{"type":"none"}'::jsonb,
  version int not null default 1,
  created_by uuid references public.profiles (id) default auth.uid(),
  updated_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.items (workspace_id);
create index on public.items (collection_id);

-- Shared environments. Variables flagged secret=true never store a value server-side:
-- each teammate keeps their own secret values locally on their machine.
create table public.environments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null,
  variables jsonb not null default '[]'::jsonb, -- [{key, value, secret, enabled}]
  version int not null default 1,
  created_by uuid references public.profiles (id) default auth.uid(),
  updated_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.environments (workspace_id);

create table public.item_revisions (
  id bigserial primary key,
  item_id uuid not null references public.items (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  version int not null,
  snapshot jsonb not null,
  edited_by uuid references public.profiles (id),
  edited_at timestamptz not null default now()
);
create index on public.item_revisions (item_id, version desc);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete cascade,
  author_id uuid not null references public.profiles (id) default auth.uid(),
  body text not null check (length(trim(body)) > 0),
  created_at timestamptz not null default now()
);
create index on public.comments (item_id, created_at);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
create or replace function public.bump_version()
returns trigger language plpgsql as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $$;

create trigger collections_bump before update on public.collections
  for each row execute function public.bump_version();
create trigger items_bump before update on public.items
  for each row execute function public.bump_version();
create trigger environments_bump before update on public.environments
  for each row execute function public.bump_version();

create or replace function public.strip_secret_values()
returns trigger language plpgsql as $$
begin
  new.variables := coalesce((
    select jsonb_agg(
      case when coalesce((v ->> 'secret')::boolean, false)
        then v || '{"value": ""}'::jsonb else v end)
    from jsonb_array_elements(new.variables) v
  ), '[]'::jsonb);
  return new;
end $$;

create trigger environments_strip_secrets before insert or update on public.environments
  for each row execute function public.strip_secret_values();

create or replace function public.record_item_revision()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'request' then
    insert into public.item_revisions (item_id, workspace_id, version, snapshot, edited_by)
    values (
      new.id, new.workspace_id, new.version,
      jsonb_build_object(
        'name', new.name, 'method', new.method, 'url', new.url,
        'params', new.params, 'headers', new.headers, 'body', new.body, 'auth', new.auth),
      new.updated_by);
  end if;
  return new;
end $$;

create trigger items_revision after insert or update on public.items
  for each row execute function public.record_item_revision();

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invites enable row level security;
alter table public.collections enable row level security;
alter table public.items enable row level security;
alter table public.environments enable row level security;
alter table public.item_revisions enable row level security;
alter table public.comments enable row level security;

-- profiles: yourself + anyone you share a workspace with
create policy "profiles_select" on public.profiles for select to authenticated using (
  id = auth.uid() or exists (
    select 1 from public.workspace_members mine
    join public.workspace_members theirs on theirs.workspace_id = mine.workspace_id
    where mine.user_id = auth.uid() and theirs.user_id = profiles.id));
create policy "profiles_update_self" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- workspaces (creation goes through create_workspace RPC)
create policy "workspaces_select" on public.workspaces for select to authenticated
  using (public.has_role(id, 'viewer'));
create policy "workspaces_update" on public.workspaces for update to authenticated
  using (public.has_role(id, 'admin'));
create policy "workspaces_delete" on public.workspaces for delete to authenticated
  using (public.has_role(id, 'owner'));

-- members
create policy "members_select" on public.workspace_members for select to authenticated
  using (public.has_role(workspace_id, 'viewer'));
create policy "members_update" on public.workspace_members for update to authenticated
  using (public.has_role(workspace_id, 'admin') and role <> 'owner')
  with check (role <> 'owner');
create policy "members_delete" on public.workspace_members for delete to authenticated
  using ((public.has_role(workspace_id, 'admin') and role <> 'owner')
         or (user_id = auth.uid() and role <> 'owner'));

-- invites
create policy "invites_select" on public.workspace_invites for select to authenticated
  using (public.has_role(workspace_id, 'admin') or lower(email) = lower(auth.jwt() ->> 'email'));
create policy "invites_insert" on public.workspace_invites for insert to authenticated
  with check (public.has_role(workspace_id, 'admin'));
create policy "invites_delete" on public.workspace_invites for delete to authenticated
  using (public.has_role(workspace_id, 'admin'));

-- content tables: viewers read, editors write
do $$
declare t text;
begin
  foreach t in array array['collections', 'items', 'environments'] loop
    execute format('create policy "%1$s_select" on public.%1$I for select to authenticated using (public.has_role(workspace_id, ''viewer''))', t);
    execute format('create policy "%1$s_insert" on public.%1$I for insert to authenticated with check (public.has_role(workspace_id, ''editor''))', t);
    execute format('create policy "%1$s_update" on public.%1$I for update to authenticated using (public.has_role(workspace_id, ''editor'')) with check (public.has_role(workspace_id, ''editor''))', t);
    execute format('create policy "%1$s_delete" on public.%1$I for delete to authenticated using (public.has_role(workspace_id, ''editor''))', t);
  end loop;
end $$;

-- revisions: read-only (written by trigger)
create policy "revisions_select" on public.item_revisions for select to authenticated
  using (public.has_role(workspace_id, 'viewer'));

-- comments: any member can comment; authors and admins can delete
create policy "comments_select" on public.comments for select to authenticated
  using (public.has_role(workspace_id, 'viewer'));
create policy "comments_insert" on public.comments for insert to authenticated
  with check (public.has_role(workspace_id, 'viewer') and author_id = auth.uid());
create policy "comments_delete" on public.comments for delete to authenticated
  using (author_id = auth.uid() or public.has_role(workspace_id, 'admin'));

-- ---------------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------------
alter table public.items replica identity full;
alter table public.collections replica identity full;
alter table public.environments replica identity full;
alter table public.comments replica identity full;

alter publication supabase_realtime add table
  public.items, public.collections, public.environments, public.comments, public.workspace_members;
