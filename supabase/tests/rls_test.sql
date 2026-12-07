-- RLS & trigger smoke test. Run after shim.sql + migrations. Aborts on first failure.
\set ON_ERROR_STOP 1
grant usage on schema public to authenticated;
grant all on all tables in schema public to authenticated;
grant all on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

insert into auth.users values
  ('11111111-1111-1111-1111-111111111111', 'alice@acme.dev'),
  ('22222222-2222-2222-2222-222222222222', 'bob@acme.dev'),
  ('33333333-3333-3333-3333-333333333333', 'eve@evil.dev');

create function pg_temp.act_as(uid text, email text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid, false);
  perform set_config('request.jwt.claim.email', email, false);
end $$;

set role authenticated;

-- Alice creates a workspace and invites Bob as viewer
select pg_temp.act_as('11111111-1111-1111-1111-111111111111', 'alice@acme.dev');
create temp table ctx as select (public.create_workspace('Acme')).id as ws;
insert into public.workspace_invites (workspace_id, email, role) select ws, 'bob@acme.dev', 'viewer' from ctx;
insert into public.collections (workspace_id, name) select ws, 'Users API' from ctx;
insert into public.items (workspace_id, collection_id, kind, name, url)
  select ws, (select id from public.collections limit 1), 'request', 'List users', 'https://api.acme.dev/users' from ctx;

do $$ begin
  assert (select count(*) from public.environments) = 1, 'default environment created';
  assert (select count(*) from public.item_revisions) = 1, 'revision on insert';
end $$;

-- Optimistic concurrency: update with stale version touches 0 rows
update public.items set url = 'https://api.acme.dev/v2/users' where version = 1;
update public.items set url = 'stale write' where version = 1;
do $$ begin
  assert (select url from public.items) = 'https://api.acme.dev/v2/users', 'stale write rejected';
  assert (select version from public.items) = 2, 'version bumped';
  assert (select count(*) from public.item_revisions) = 2, 'revision on update';
end $$;

-- Secrets never stored server side
update public.environments set variables =
  '[{"key":"base","value":"https://x","secret":false,"enabled":true},{"key":"token","value":"sk_live_123","secret":true,"enabled":true}]';
do $$ begin
  assert (select variables->1->>'value' from public.environments) = '', 'secret value stripped';
  assert (select variables->0->>'value' from public.environments) = 'https://x', 'plain value kept';
end $$;

-- Eve (outsider) sees nothing and cannot write
select pg_temp.act_as('33333333-3333-3333-3333-333333333333', 'eve@evil.dev');
do $$ begin
  assert (select count(*) from public.workspaces) = 0, 'eve sees no workspaces';
  assert (select count(*) from public.items) = 0, 'eve sees no items';
  assert public.accept_pending_invites() = 0, 'eve has no invites';
end $$;
update public.items set name = 'pwned';

-- Bob accepts invite as viewer: can read + comment, cannot edit
select pg_temp.act_as('22222222-2222-2222-2222-222222222222', 'bob@acme.dev');
do $$ begin
  assert public.accept_pending_invites() = 1, 'bob accepted invite';
  assert (select count(*) from public.items) = 1, 'bob reads items';
  assert (select count(*) from public.profiles) = 2, 'bob sees alice + self';
end $$;
update public.items set name = 'viewer edit';
insert into public.comments (workspace_id, item_id, body) select workspace_id, id, 'LGTM' from public.items;
do $$ begin
  assert (select name from public.items) = 'List users', 'viewer cannot edit, eve could not edit';
  assert (select count(*) from public.comments) = 1, 'viewer can comment';
end $$;

-- Bob cannot promote himself
update public.workspace_members set role = 'admin' where user_id = auth.uid();
do $$ begin
  assert (select role from public.workspace_members where user_id = auth.uid()) = 'viewer', 'no self-promotion';
end $$;

select 'ALL RLS TESTS PASSED' as result;
