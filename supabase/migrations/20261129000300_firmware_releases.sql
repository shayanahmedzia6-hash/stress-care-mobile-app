-- Firmware OTA catalog
create table if not exists public.firmware_releases (
  id uuid primary key default gen_random_uuid(),
  version text not null unique,
  notes text,
  download_url text not null,
  file_size integer,
  sha256 text,
  active boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id)
);

create index if not exists idx_fw_active on public.firmware_releases (active, created_at desc);

alter table public.firmware_releases enable row level security;

drop policy if exists "fw_select_authenticated" on public.firmware_releases;
create policy "fw_select_authenticated"
  on public.firmware_releases for select
  to authenticated
  using (active = true or auth.uid() = created_by);

drop policy if exists "fw_insert_superadmin" on public.firmware_releases;
create policy "fw_insert_superadmin"
  on public.firmware_releases for insert
  to authenticated
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_super_admin = true
    )
  );

drop policy if exists "fw_update_superadmin" on public.firmware_releases;
create policy "fw_update_superadmin"
  on public.firmware_releases for update
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_super_admin = true
    )
  );
