create function public.read_zine(p_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'revision', p.revision,
    'project', jsonb_build_object(
      'title', p.title, 'author', p.author, 'issue', p.issue,
      'publishedOn', coalesce(p.published_on::text, ''), 'language', p.language,
      'theme', p.theme_id, 'mode', p.print_mode,
      'brightness', p.settings -> 'brightness', 'contrast', p.settings -> 'contrast',
      'pages', (select jsonb_agg(jsonb_build_object('id', c.client_id, 'layoutId', c.layout_id, 'content', c.content)
                               order by c.position) from public.zine_pages c where c.project_id = p.id)
    ),
    'assets', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'clientId', a.client_id, 'name', a.filename, 'path', a.storage_path,
      'mime', a.mime, 'width', a.width, 'height', a.height, 'bytes', a.bytes
    ) order by a.created_at, a.client_id), '[]'::jsonb) from public.zine_assets a where a.project_id = p.id)
  )
  from public.zine_projects p
  where p.id = p_id and p.owner_id = auth.uid() and not p.deleting;
$$;

create function public.save_zine(p_id uuid, p_revision integer, p_project jsonb, p_assets jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_previous public.zine_projects%rowtype;
  v_pages jsonb := p_project -> 'pages';
  v_count integer;
  v_page jsonb;
  v_position integer;
  v_content jsonb;
  v_entry jsonb;
  v_slot text;
  v_crop jsonb;
  v_asset jsonb;
  v_paths text[] := '{}';
  v_asset_ids text[] := '{}';
  v_path text;
  v_prefix text := concat(v_owner, '/', p_id, '/');
  v_ext text;
  v_revision integer;
begin
  if v_owner is null then raise exception 'ZINE_AUTH_REQUIRED' using errcode = '42501'; end if;
  if p_id is null or p_revision is null or p_revision < 0
    or jsonb_typeof(p_project) is distinct from 'object'
    or jsonb_typeof(v_pages) is distinct from 'array'
    or jsonb_typeof(p_assets) is distinct from 'array'
    or octet_length(p_project::text) > 1500000 or octet_length(p_assets::text) > 70000 then
    raise exception 'ZINE_INVALID_PROJECT' using errcode = '22023';
  end if;

  v_count := jsonb_array_length(v_pages);
  if v_count not in (8, 12, 16, 20, 24) or jsonb_array_length(p_assets) > 50
    or jsonb_typeof(p_project -> 'title') is distinct from 'string'
    or jsonb_typeof(p_project -> 'author') is distinct from 'string'
    or jsonb_typeof(p_project -> 'issue') is distinct from 'string'
    or jsonb_typeof(p_project -> 'publishedOn') is distinct from 'string'
    or jsonb_typeof(p_project -> 'brightness') is distinct from 'number'
    or jsonb_typeof(p_project -> 'contrast') is distinct from 'number'
    or (p_project ->> 'brightness')::numeric not between -.5 and .5
    or (p_project ->> 'contrast')::numeric not between .5 and 1.5 then
    raise exception 'ZINE_INVALID_PROJECT' using errcode = '22023';
  end if;

  -- Lock saves and deletions for this book. Revision zero creates the book and its first page set together.
  select * into v_previous from public.zine_projects
    where id = p_id and owner_id = v_owner for update;
  if found then
    if v_previous.deleting or v_previous.revision <> p_revision then
      raise exception 'ZINE_REVISION_CONFLICT' using errcode = 'PT409';
    end if;
  elsif p_revision <> 0 then
    raise exception 'ZINE_NOT_FOUND' using errcode = '42501';
  end if;
  v_revision := p_revision + 1;

  for v_asset in select value from jsonb_array_elements(p_assets) loop
    v_ext := case v_asset ->> 'mime'
      when 'image/jpeg' then '.jpg' when 'image/png' then '.png' when 'image/webp' then '.webp' end;
    if v_ext is null or not coalesce((v_asset ->> 'clientId') ~ '^asset-[0-9]{1,6}$', false)
      or (v_asset ->> 'clientId') = any(v_asset_ids)
      or jsonb_typeof(v_asset -> 'name') is distinct from 'string'
      or jsonb_typeof(v_asset -> 'bytes') is distinct from 'number'
      or jsonb_typeof(v_asset -> 'width') is distinct from 'number'
      or jsonb_typeof(v_asset -> 'height') is distinct from 'number' then
      raise exception 'ZINE_INVALID_ASSET' using errcode = '22023';
    end if;
    v_path := v_prefix || (v_asset ->> 'id')::uuid::text || v_ext;
    if v_path is null or v_path = any(v_paths)
      or exists (select 1 from public.zine_asset_cleanup where project_id = p_id and storage_path = v_path)
      or not exists (select 1 from storage.objects o
          where o.bucket_id = 'zine-assets' and o.name = v_path
          and o.metadata ->> 'size' = v_asset ->> 'bytes'
          and o.metadata ->> 'mimetype' = v_asset ->> 'mime') then
      raise exception 'ZINE_MISSING_ASSET' using errcode = '22023';
    end if;
    v_paths := array_append(v_paths, v_path);
    v_asset_ids := array_append(v_asset_ids, v_asset ->> 'clientId');
  end loop;

  for v_page, v_position in select value, ordinality::integer from jsonb_array_elements(v_pages) with ordinality loop
    v_content := v_page -> 'content';
    if jsonb_typeof(v_page -> 'id') is distinct from 'string'
      or jsonb_typeof(v_content) is distinct from 'object'
      or (case when v_position = 1 then (v_page ->> 'layoutId') is distinct from 'cover'
              when v_position = v_count then (v_page ->> 'layoutId') is distinct from 'back'
              else not coalesce((v_page ->> 'layoutId') in ('single','double','quad','essay','mixed','landscape','gallery'),false)
         end) then
      raise exception 'ZINE_INVALID_PAGE' using errcode = '22023';
    end if;
    for v_slot, v_entry in select key, value from jsonb_each(v_content) loop
      if v_slot ~ '^(photo[1-6]|logo)$' then
        v_crop := v_entry -> 'crop';
        if (v_entry ->> 'kind') is distinct from 'image'
          or not coalesce((v_entry ->> 'assetId') = any(v_asset_ids), false)
          or not coalesce((v_crop ->> 'fit') in ('cover', 'contain'), false)
          or jsonb_typeof(v_crop -> 'focalX') is distinct from 'number'
          or jsonb_typeof(v_crop -> 'focalY') is distinct from 'number'
          or jsonb_typeof(v_crop -> 'zoom') is distinct from 'number'
          or (v_crop ->> 'focalX')::numeric not between 0 and 1
          or (v_crop ->> 'focalY')::numeric not between 0 and 1
          or (v_crop ->> 'zoom')::numeric not between 1 and 3 then
          raise exception 'ZINE_INVALID_IMAGE_SLOT' using errcode = '22023';
        end if;
      elsif v_slot in ('title','subtitle','issue','heading','body','caption','caption1','caption2','colophon','pageNumber') then
        if (v_entry ->> 'kind') is distinct from 'text'
          or jsonb_typeof(v_entry -> 'value') is distinct from 'string'
          or char_length(v_entry ->> 'value') > 4000
          or (v_entry ? 'size' and (jsonb_typeof(v_entry -> 'size') is distinct from 'number'
            or (v_entry ->> 'size')::numeric not between 7 and 30)) then
          raise exception 'ZINE_INVALID_TEXT_SLOT' using errcode = '22023';
        end if;
      else
        raise exception 'ZINE_INVALID_SLOT' using errcode = '22023';
      end if;
    end loop;
  end loop;

  insert into public.zine_projects as target (id, owner_id, title, author, issue, published_on, language, page_count,
    theme_id, theme_version, print_mode, settings, revision)
  values (p_id, v_owner, p_project ->> 'title', p_project ->> 'author', p_project ->> 'issue',
    nullif(p_project ->> 'publishedOn', '')::date, p_project ->> 'language', v_count, p_project ->> 'theme', 1,
    p_project ->> 'mode', jsonb_build_object('brightness', p_project -> 'brightness', 'contrast', p_project -> 'contrast'), v_revision)
  on conflict (id) do update set title = excluded.title, author = excluded.author, issue = excluded.issue,
    published_on = excluded.published_on, language = excluded.language, page_count = excluded.page_count,
    theme_id = excluded.theme_id, theme_version = excluded.theme_version, print_mode = excluded.print_mode,
    settings = excluded.settings, revision = excluded.revision, updated_at = now()
  where target.owner_id = v_owner and not target.deleting and target.revision = p_revision;
  if not found then raise exception 'ZINE_REVISION_CONFLICT' using errcode = 'PT409'; end if;

  insert into public.zine_asset_cleanup(project_id, owner_id, storage_path)
    select p_id, v_owner, storage_path from public.zine_assets
    where project_id = p_id and not (storage_path = any(v_paths))
    on conflict do nothing;
  delete from public.zine_assets where project_id = p_id;
  insert into public.zine_assets(id, project_id, owner_id, client_id, filename, storage_path, mime, width, height, bytes)
    select (a ->> 'id')::uuid, p_id, v_owner, a ->> 'clientId', a ->> 'name', v_paths[n], a ->> 'mime',
      (a ->> 'width')::integer, (a ->> 'height')::integer, (a ->> 'bytes')::integer
    from jsonb_array_elements(p_assets) with ordinality as asset(a, n);

  delete from public.zine_pages where project_id = p_id;
  insert into public.zine_pages(project_id, owner_id, client_id, position, layout_id, content)
    select p_id, v_owner, page ->> 'id', n, page ->> 'layoutId', page -> 'content'
    from jsonb_array_elements(v_pages) with ordinality as pages(page, n);
  return v_revision;
end;
$$;

create function public.queue_zine_uploads(p_id uuid, p_paths text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  perform 1 from public.zine_projects where id = p_id and owner_id = v_owner for update;
  if not found then raise exception 'ZINE_NOT_FOUND' using errcode = '42501'; end if;
  if coalesce(cardinality(p_paths), 0) > 50 then raise exception 'ZINE_INVALID_ASSET' using errcode = '22023'; end if;
  insert into public.zine_asset_cleanup(project_id, owner_id, storage_path)
    select p_id, v_owner, o.name from storage.objects o
    where o.bucket_id = 'zine-assets' and o.name = any(p_paths)
      and split_part(o.name, '/', 1) = v_owner::text and split_part(o.name, '/', 2) = p_id::text
      and not exists (select 1 from public.zine_assets a where a.storage_path = o.name)
    on conflict do nothing;
end;
$$;

create function public.finish_zine_asset_cleanup(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.zine_asset_cleanup q where q.project_id = p_id and q.owner_id = auth.uid()
    and not exists (select 1 from storage.objects o
      where o.bucket_id = 'zine-assets' and o.name = q.storage_path);
$$;

create function public.begin_zine_deletion(p_id uuid, p_revision integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.zine_projects set deleting = true, updated_at = now()
    where id = p_id and owner_id = auth.uid() and (deleting or revision = p_revision);
  if not found then raise exception 'ZINE_REVISION_CONFLICT' using errcode = 'PT409'; end if;
end;
$$;

create function public.finish_zine_deletion(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  perform 1 from public.zine_projects where id = p_id and owner_id = v_owner and deleting for update;
  if not found then return; end if;
  if exists (select 1 from storage.objects where bucket_id = 'zine-assets'
    and starts_with(name, concat(v_owner, '/', p_id, '/'))) then
    raise exception 'ZINE_CLEANUP_PENDING' using errcode = '55000';
  end if;
  delete from public.zine_projects where id = p_id and owner_id = v_owner;
end;
$$;

revoke all on function public.read_zine(uuid), public.save_zine(uuid, integer, jsonb, jsonb),
  public.queue_zine_uploads(uuid, text[]), public.finish_zine_asset_cleanup(uuid),
  public.begin_zine_deletion(uuid, integer), public.finish_zine_deletion(uuid) from public, anon;
grant execute on function public.read_zine(uuid), public.save_zine(uuid, integer, jsonb, jsonb),
  public.queue_zine_uploads(uuid, text[]), public.finish_zine_asset_cleanup(uuid),
  public.begin_zine_deletion(uuid, integer), public.finish_zine_deletion(uuid) to authenticated;
