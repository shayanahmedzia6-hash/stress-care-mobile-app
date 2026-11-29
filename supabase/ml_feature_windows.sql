-- StressCare — feature+label windows only (run in SQL Editor)
-- Cloud stores extracted features + label, not continuous vitals.

create table if not exists public.ml_feature_windows (
  id bigserial primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  captured_at timestamptz not null,
  features jsonb not null,
  label smallint not null,
  label_text text not null,
  probability double precision,
  source text not null check (source in ('device', 'phone')),
  model_version text,
  device_fw text,
  created_at timestamptz not null default now()
);

create index if not exists idx_ml_feat_user_ts
  on public.ml_feature_windows (user_id, captured_at desc);

alter table public.ml_feature_windows enable row level security;

drop policy if exists "ml_feat_select_own" on public.ml_feature_windows;
create policy "ml_feat_select_own"
  on public.ml_feature_windows for select
  using (auth.uid() = user_id);

drop policy if exists "ml_feat_insert_own" on public.ml_feature_windows;
create policy "ml_feat_insert_own"
  on public.ml_feature_windows for insert
  with check (auth.uid() = user_id);

drop policy if exists "ml_feat_update_own" on public.ml_feature_windows;
create policy "ml_feat_update_own"
  on public.ml_feature_windows for update
  using (auth.uid() = user_id);
