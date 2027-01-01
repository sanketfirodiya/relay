-- Run after rls_test.sql in the same test database/session.
\set ON_ERROR_STOP 1

-- Bob is a viewer and Eve is an outsider: neither can import into Alice's workspace.
select pg_temp.act_as('22222222-2222-2222-2222-222222222222', 'bob@acme.dev');
do $$ begin
  begin
    perform public.import_postman((select ws from ctx), '{"collections":[],"environments":[]}');
    raise exception 'viewer import was allowed';
  exception when raise_exception then
    if sqlerrm not like 'Only workspace editors%' then raise; end if;
  end;
end $$;
select pg_temp.act_as('33333333-3333-3333-3333-333333333333', 'eve@evil.dev');
do $$ begin
  begin
    perform public.import_postman((select ws from ctx), '{"collections":[],"environments":[]}');
    raise exception 'outsider import was allowed';
  exception when raise_exception then
    if sqlerrm not like 'Only workspace editors%' then raise; end if;
  end;
end $$;

select pg_temp.act_as('11111111-1111-1111-1111-111111111111', 'alice@acme.dev');
create temp table imported as select public.import_postman((select ws from ctx), '{
  "collections":[{"id":"aaaaaaaa-0000-4000-8000-000000000001","name":"Imported API","description":"Nested requests","items":[
    {"id":"aaaaaaaa-0000-4000-8000-000000000003","parent_id":"aaaaaaaa-0000-4000-8000-000000000002","kind":"request","name":"Nested request","method":"POST","url":"{{host}}/users","headers":[],"params":[],"body":{"mode":"json","raw":"{}"},"auth":{"type":"none"}},
    {"id":"aaaaaaaa-0000-4000-8000-000000000002","parent_id":null,"kind":"folder","name":"Users"}
  ]}],
  "environments":[{"id":"aaaaaaaa-0000-4000-8000-000000000004","name":"Imported environment","variables":[
    {"key":"host","value":"https://example.test","enabled":true,"secret":false},
    {"key":"token","value":"must-not-be-stored","enabled":true,"secret":true}
  ]}]
}') as result;

do $$ begin
  assert (select jsonb_array_length(result -> 'collections') from imported) = 1, 'collection returned';
  assert (select jsonb_array_length(result -> 'items') from imported) = 2, 'folder and request returned';
  assert (select parent_id from public.items where id = 'aaaaaaaa-0000-4000-8000-000000000003') = 'aaaaaaaa-0000-4000-8000-000000000002'::uuid, 'folder hierarchy preserved';
  assert (select variables -> 1 ->> 'value' from public.environments where id = 'aaaaaaaa-0000-4000-8000-000000000004') = '', 'secret stripped by server';
  assert (select variables -> 0 ->> 'value' from public.environments where id = 'aaaaaaaa-0000-4000-8000-000000000004') = 'https://example.test', 'ordinary value preserved';
  assert (select count(*) from public.item_revisions where item_id = 'aaaaaaaa-0000-4000-8000-000000000003') = 1, 'initial revision created';
end $$;

-- An invalid environment rolls back the collection created earlier in the same call.
do $$ begin
  begin
    perform public.import_postman((select ws from ctx), '{
      "collections":[{"id":"bbbbbbbb-0000-4000-8000-000000000001","name":"Must roll back","items":[]}],
      "environments":[{"id":"bbbbbbbb-0000-4000-8000-000000000002","name":"","variables":[]}]
    }');
    raise exception 'invalid import was allowed';
  exception when raise_exception then
    if sqlerrm not like 'An environment name%' then raise; end if;
  end;
  assert not exists (select 1 from public.collections where id = 'bbbbbbbb-0000-4000-8000-000000000001'), 'no partial collection after failure';
end $$;

select 'ALL IMPORT TESTS PASSED' as result;
