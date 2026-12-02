-- Paired model releases: ESP32 .h artifact + active flag + models storage policies

alter table public.model_releases
  add column if not exists esp32_header_path text,
  add column if not exists esp32_header_sha256 text,
  add column if not exists active boolean not null default false,
  add column if not exists firmware_download_url text,
  add column if not exists mobile_download_url text;

create index if not exists idx_model_releases_active
  on public.model_releases (active, published_at desc)
  where active = true;

-- Storage bucket for mobile JSON + ESP32 .h (Dashboard may already have created it)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'models',
  'models',
  true,
  52428800,
  array[
    'application/json',
    'application/octet-stream',
    'text/plain',
    'text/x-c',
    'text/x-c++hdr'
  ]::text[]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit;

drop policy if exists "models_public_read" on storage.objects;
create policy "models_public_read"
  on storage.objects for select
  to public
  using (bucket_id = 'models');

drop policy if exists "models_superadmin_insert" on storage.objects;
create policy "models_superadmin_insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'models' and public.is_super_admin());

drop policy if exists "models_superadmin_update" on storage.objects;
create policy "models_superadmin_update"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'models' and public.is_super_admin())
  with check (bucket_id = 'models' and public.is_super_admin());

drop policy if exists "models_superadmin_delete" on storage.objects;
create policy "models_superadmin_delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'models' and public.is_super_admin());

-- Authenticated clients need SELECT for REST + Realtime RLS checks
grant select on public.model_releases to authenticated;

-- Full replica identity so UPDATE payloads include status/active for filters
alter table public.model_releases replica identity full;

-- Realtime (idempotent): add table to supabase_realtime publication when missing
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'model_releases'
  ) then
    alter publication supabase_realtime add table public.model_releases;
  end if;
exception
  when others then
    raise notice 'realtime publication skip: %', sqlerrm;
end $$;
