-- Run with psql against an isolated database with both migrations applied.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id, email) values
  ('10000000-0000-4000-8000-000000000001', 'zine-sql-first@example.test'),
  ('10000000-0000-4000-8000-000000000002', 'zine-sql-second@example.test');

create temporary table fixture (doc jsonb, id uuid, photo uuid);
insert into fixture
select jsonb_build_object(
  'title','一冊目','author','','issue','','publishedOn','','language','ja',
  'theme','minimal','mode','color','brightness',0,'contrast',1,
  'pages', (select jsonb_agg(jsonb_build_object('id','page-' || n,
    'layoutId',case when n = 1 then 'cover' when n = 8 then 'back' else 'single' end,
    'content','{}'::jsonb) order by n) from generate_series(1,8) n)
), '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001';
grant select on fixture to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
do $$
declare f record; asset jsonb; v_path text;
begin
  select * into f from fixture;
  if public.save_zine(f.id, 0, f.doc, '[]') <> 1 then raise exception 'creation failed'; end if;
  v_path := auth.uid()::text || '/' || f.id::text || '/' || f.photo::text || '.png';
  insert into storage.objects(bucket_id,name,metadata) values
    ('zine-assets', v_path, '{"size":12,"mimetype":"image/png"}');
  f.doc := jsonb_set(f.doc, '{pages,0,content,photo1}',
    '{"kind":"image","assetId":"asset-1","crop":{"fit":"cover","focalX":0.33,"focalY":0.6,"zoom":1.5}}');
  asset := jsonb_build_object('id',f.photo,'clientId','asset-1','name','test.png',
    'mime','image/png','width',1,'height',1,'bytes',12);
  if public.save_zine(f.id, 1, f.doc, jsonb_build_array(asset)) <> 2 then
    raise exception 'photo save failed';
  end if;
  if public.read_zine(f.id) -> 'project' is distinct from f.doc then raise exception 'round-trip mismatch'; end if;
  if (select cover_path from public.zine_library where id=f.id) is distinct from v_path then
    raise exception 'cover lookup failed';
  end if;
  if not exists (select 1 from storage.objects where name = v_path) then raise exception 'owner cannot read'; end if;
  delete from storage.objects where name = v_path;
  if found then raise exception 'attached object deletion was allowed'; end if;
  begin
    perform public.save_zine(f.id, 1, f.doc, jsonb_build_array(asset));
    raise exception 'stale save was allowed';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform public.save_zine(f.id, 2, f.doc, '[]');
    raise exception 'missing asset reference was accepted';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
do $$
declare f record;
begin
  select * into f from fixture;
  if exists(select 1 from public.zine_library where id = f.id)
    or exists(select 1 from public.zine_projects where id = f.id)
    or exists(select 1 from public.zine_pages where project_id = f.id)
    or exists(select 1 from public.zine_assets where project_id = f.id)
    or exists(select 1 from storage.objects where split_part(name, '/', 2) = f.id::text)
    or public.read_zine(f.id) is not null then
    raise exception 'another account saw private data';
  end if;
  begin
    perform public.save_zine(f.id, 2, f.doc, '[]');
    raise exception 'another account saved the project';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.begin_zine_deletion(f.id, 2);
    raise exception 'another account deleted the project';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    insert into storage.objects(bucket_id,name,metadata) values
      ('zine-assets','10000000-0000-4000-8000-000000000001/' || f.id::text || '/' || gen_random_uuid() || '.png',
      '{"size":12,"mimetype":"image/png"}');
    raise exception 'another account uploaded a photo';
  exception when insufficient_privilege then null;
  end;
  delete from storage.objects where split_part(name, '/', 2) = f.id::text;
  if found then raise exception 'another account deleted a photo'; end if;
end;
$$;

set local role anon;
select set_config('request.jwt.claim.sub', '', true);
do $$
begin
  if has_table_privilege('anon', 'public.zine_projects', 'SELECT')
    or has_function_privilege('anon','public.read_zine(uuid)','EXECUTE')
    or has_function_privilege('anon','public.save_zine(uuid,integer,jsonb,jsonb)','EXECUTE')
    or exists (select 1 from storage.objects where bucket_id='zine-assets') then
    raise exception 'anonymous access was allowed';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
do $$
declare f record;
begin
  select * into f from fixture;
  if public.save_zine(f.id, 2, f.doc, '[]') <> 3 then raise exception 'photo unlink failed'; end if;
  if not exists (select 1 from public.zine_asset_cleanup where project_id = f.id) then
    raise exception 'cleanup was not recorded';
  end if;
  perform public.begin_zine_deletion(f.id, 3);
  begin
    perform public.finish_zine_deletion(f.id);
    raise exception 'metadata deleted before object cleanup';
  exception when object_not_in_prerequisite_state then null;
  end;
  begin
    insert into storage.objects(bucket_id,name, metadata)
      values ('zine-assets',auth.uid()::text || '/' || f.id::text || '/' || gen_random_uuid() || '.png',
        '{"size":12,"mimetype":"image/png"}');
    raise exception 'upload permitted during deletion';
  exception when insufficient_privilege then null;
  end;
  delete from storage.objects where split_part(name, '/', 2) = f.id::text;
  if not found then raise exception 'owner could not delete queued object'; end if;
  perform public.finish_zine_asset_cleanup(f.id);
  perform public.finish_zine_deletion(f.id);
  if exists (select 1 from public.zine_library where id = f.id) then raise exception 'deletion failed'; end if;
end;
$$;
rollback;
