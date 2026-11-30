create table public.zine_projects (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete restrict,
  title text not null check (char_length(title) <= 180),
  author text not null check (char_length(author) <= 120),
  issue text not null check (char_length(issue) <= 120),
  published_on date,
  language text not null check (language in ('ja', 'en')),
  page_count integer not null check (page_count in (8, 12, 16, 20, 24)),
  theme_id text not null check (theme_id in ('minimal', 'vintage-film', 'magazine', 'mono-simple')),
  theme_version integer not null check (theme_version = 1),
  print_mode text not null check (print_mode in ('color', 'mono')),
  settings jsonb not null,
  revision integer not null check (revision > 0),
  deleting boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table public.zine_pages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  owner_id uuid not null,
  client_id text not null check (char_length(client_id) between 1 and 40),
  position integer not null check (position between 1 and 24),
  layout_id text not null,
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  unique (project_id, client_id),
  unique (project_id, position) deferrable,
  foreign key (project_id, owner_id) references public.zine_projects(id, owner_id) on delete cascade
);

create table public.zine_assets (
  id uuid primary key,
  project_id uuid not null,
  owner_id uuid not null,
  client_id text not null check (client_id ~ '^asset-[0-9]{1,6}$'),
  filename text not null check (char_length(filename) between 1 and 220),
  storage_path text not null unique,
  mime text not null check (mime in ('image/jpeg','image/png','image/webp')),
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  bytes integer not null check (bytes between 1 and 20000000),
  created_at timestamptz not null default now(),
  check (width::bigint * height <= 40000000),
  unique (project_id, client_id),
  foreign key (project_id, owner_id) references public.zine_projects(id, owner_id) on delete cascade
);

create table public.zine_asset_cleanup (
  project_id uuid not null,
  owner_id uuid not null,
  storage_path text not null,
  primary key (project_id, storage_path),
  foreign key (project_id, owner_id) references public.zine_projects(id, owner_id) on delete cascade
);

create index zine_projects_owner_update on public.zine_projects(owner_id, updated_at desc);
create index zine_pages_owner on public.zine_pages(owner_id);
create index zine_assets_owner on public.zine_assets(owner_id);
create index zine_asset_cleanup_owner on public.zine_asset_cleanup(owner_id);

alter table public.zine_projects enable row level security;
alter table public.zine_pages enable row level security;
alter table public.zine_assets enable row level security;
alter table public.zine_asset_cleanup enable row level security;

create policy zine_project_owner_read on public.zine_projects for select to authenticated
  using (owner_id = (select auth.uid()));
create policy zine_page_owner_read on public.zine_pages for select to authenticated
  using (owner_id = (select auth.uid()));
create policy zine_asset_owner_read on public.zine_assets for select to authenticated
  using (owner_id = (select auth.uid()));
create policy zine_cleanup_owner_read on public.zine_asset_cleanup for select to authenticated
  using (owner_id = (select auth.uid()));

revoke all on public.zine_projects, public.zine_pages, public.zine_assets, public.zine_asset_cleanup from public, anon, authenticated;
grant select on public.zine_projects, public.zine_pages, public.zine_assets, public.zine_asset_cleanup to authenticated;

create view public.zine_library with (security_invoker = true) as
  select p.id, p.title, p.page_count, p.updated_at, p.revision, p.deleting, a.storage_path as cover_path
  from public.zine_projects p
  left join public.zine_pages c on c.project_id = p.id and c.position = 1
  left join public.zine_assets a on a.project_id = p.id and a.client_id = c.content -> 'photo1' ->> 'assetId';

revoke all on public.zine_library from public, anon, authenticated;
grant select on public.zine_library to authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('zine-assets', 'zine-assets', false, 20000000, array['image/jpeg','image/png','image/webp']);

create schema zine_private;
grant usage on schema zine_private to authenticated;

create function zine_private.valid_path(p_name text) returns boolean
language sql immutable set search_path = '' as $$
  select p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$';
$$;

-- A Storage upload waits for a concurrent project deletion before its insert policy is evaluated.
create function zine_private.can_upload(p_name text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not zine_private.valid_path(p_name)
    or split_part(p_name, '/', 1) <> auth.uid()::text then return false; end if;

  perform 1 from public.zine_projects
    where id::text = split_part(p_name, '/', 2) and owner_id = auth.uid() and not deleting
    for share;
  if not found then return false; end if;
  return not exists (select 1 from public.zine_asset_cleanup where storage_path = p_name);
end;
$$;

revoke all on function zine_private.valid_path(text), zine_private.can_upload(text) from public;
grant execute on function zine_private.valid_path(text), zine_private.can_upload(text) to authenticated;

create policy zine_storage_read on storage.objects for select to authenticated using (
  bucket_id = 'zine-assets'
  and split_part(name, '/', 1) = (select auth.uid())::text
  and exists (select 1 from public.zine_projects p
    where p.id::text = split_part(name, '/', 2) and p.owner_id = (select auth.uid()))
);
create policy zine_storage_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'zine-assets' and zine_private.can_upload(name)
);
create policy zine_storage_delete on storage.objects for delete to authenticated using (
  bucket_id = 'zine-assets'
  and split_part(name, '/', 1) = (select auth.uid())::text
  and exists (select 1 from public.zine_projects p
    where p.id::text = split_part(name, '/', 2) and p.owner_id = (select auth.uid())
      and (p.deleting or exists (select 1 from public.zine_asset_cleanup q
        where q.project_id = p.id and q.storage_path = name)))
);
