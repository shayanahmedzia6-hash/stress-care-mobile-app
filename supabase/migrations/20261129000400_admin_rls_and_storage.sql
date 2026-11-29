-- Superadmin helper + admin RLS for product admin panel
-- Storage: ensure bucket "firmware" exists (Dashboard or storage API).

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.is_super_admin = true
  );
$$;

revoke all on function public.is_super_admin() from public;
grant execute on function public.is_super_admin() to authenticated;

-- Profiles: superadmin can read all
drop policy if exists "profiles_select_superadmin" on public.profiles;
create policy "profiles_select_superadmin"
  on public.profiles for select
  to authenticated
  using (public.is_super_admin());

-- ML feature windows: superadmin can read all
drop policy if exists "ml_feat_select_superadmin" on public.ml_feature_windows;
create policy "ml_feat_select_superadmin"
  on public.ml_feature_windows for select
  to authenticated
  using (public.is_super_admin());

-- Firmware: superadmin can list all releases (not only active / own)
drop policy if exists "fw_select_superadmin_all" on public.firmware_releases;
create policy "fw_select_superadmin_all"
  on public.firmware_releases for select
  to authenticated
  using (public.is_super_admin());

-- Storage bucket for firmware binaries (idempotent)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'firmware',
  'firmware',
  true,
  52428800,
  array['application/octet-stream', 'application/macbinary', 'application/x-binary']::text[]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit;

-- Public read of firmware objects (phones download active .bin)
drop policy if exists "firmware_public_read" on storage.objects;
create policy "firmware_public_read"
  on storage.objects for select
  to public
  using (bucket_id = 'firmware');

-- Superadmin upload / update / delete
drop policy if exists "firmware_superadmin_insert" on storage.objects;
create policy "firmware_superadmin_insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'firmware' and public.is_super_admin());

drop policy if exists "firmware_superadmin_update" on storage.objects;
create policy "firmware_superadmin_update"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'firmware' and public.is_super_admin());

drop policy if exists "firmware_superadmin_delete" on storage.objects;
create policy "firmware_superadmin_delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'firmware' and public.is_super_admin());
