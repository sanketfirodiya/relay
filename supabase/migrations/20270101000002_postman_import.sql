-- Import a complete batch in one transaction, using the caller's existing RLS.
create or replace function public.import_postman(target_workspace uuid, payload jsonb)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  c jsonb;
  e jsonb;
  collection_id uuid;
  environment_id uuid;
  collection_ids uuid[] := '{}';
  environment_ids uuid[] := '{}';
  item_count int := 0;
  next_sort int;
begin
  if auth.uid() is null or not public.has_role(target_workspace, 'editor') then
    raise exception 'Only workspace editors can import collections and environments.';
  end if;
  if coalesce(jsonb_typeof(payload -> 'collections'), 'null') <> 'array'
     or coalesce(jsonb_typeof(payload -> 'environments'), 'null') <> 'array' then
    raise exception 'Invalid import payload.';
  end if;
  if octet_length(payload::text) > 5242880
     or jsonb_array_length(payload -> 'collections') > 20
     or jsonb_array_length(payload -> 'environments') > 40 then
    raise exception 'Import exceeds the batch size limit.';
  end if;
  if jsonb_array_length(payload -> 'collections') + jsonb_array_length(payload -> 'environments') = 0 then
    raise exception 'Nothing to import.';
  end if;

  select coalesce(max(sort_order) + 1, 0) into next_sort
    from public.collections where workspace_id = target_workspace;

  for c in select value from jsonb_array_elements(payload -> 'collections') loop
    if coalesce(btrim(c ->> 'name'), '') = ''
       or coalesce(jsonb_typeof(c -> 'items'), 'null') <> 'array' then
      raise exception 'A collection name and items array are required.';
    end if;
    item_count := item_count + jsonb_array_length(c -> 'items');
    if item_count > 2000 then raise exception 'Import at most 2,000 items at a time.'; end if;
    collection_id := (c ->> 'id')::uuid;
    insert into public.collections (id, workspace_id, name, description, sort_order)
      values (collection_id, target_workspace, c ->> 'name', coalesce(c ->> 'description', ''), next_sort);
    next_sort := next_sort + 1;
    collection_ids := array_append(collection_ids, collection_id);

    -- Parents and children are inserted in one statement so all folder FKs resolve.
    insert into public.items (
      id, workspace_id, collection_id, parent_id, kind, name, sort_order,
      method, url, params, headers, body, auth
    ) select
      x.id, target_workspace, collection_id, x.parent_id, x.kind, x.name,
      coalesce(x.sort_order, 0), coalesce(x.method, 'GET'), coalesce(x.url, ''),
      coalesce(x.params, '[]'::jsonb), coalesce(x.headers, '[]'::jsonb),
      coalesce(x.body, '{"mode":"none","raw":""}'::jsonb),
      coalesce(x.auth, '{"type":"none"}'::jsonb)
    from jsonb_to_recordset(c -> 'items') as x(
      id uuid, parent_id uuid, kind text, name text, sort_order int,
      method text, url text, params jsonb, headers jsonb, body jsonb, auth jsonb
    );
  end loop;

  for e in select value from jsonb_array_elements(payload -> 'environments') loop
    if coalesce(btrim(e ->> 'name'), '') = ''
       or coalesce(jsonb_typeof(e -> 'variables'), 'null') <> 'array' then
      raise exception 'An environment name and variables array are required.';
    end if;
    if jsonb_array_length(e -> 'variables') > 2000 then
      raise exception 'An environment can contain at most 2,000 variables.';
    end if;
    environment_id := (e ->> 'id')::uuid;
    insert into public.environments (id, workspace_id, name, variables)
      values (environment_id, target_workspace, e ->> 'name', e -> 'variables');
    environment_ids := array_append(environment_ids, environment_id);
  end loop;

  return jsonb_build_object(
    'collections', coalesce((select jsonb_agg(to_jsonb(r)) from public.collections r where r.id = any(collection_ids)), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(to_jsonb(r)) from public.items r where r.collection_id = any(collection_ids)), '[]'::jsonb),
    'environments', coalesce((select jsonb_agg(to_jsonb(r)) from public.environments r where r.id = any(environment_ids)), '[]'::jsonb)
  );
end $$;

revoke all on function public.import_postman(uuid, jsonb) from public, anon;
grant execute on function public.import_postman(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
