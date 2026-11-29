-- P1+ schema stubs ported from stresscare admin docs (Firebase → Supabase).
-- Tables exist for upcoming admin modules; mobile does not write these yet.

-- Paired ML / model releases (MODEL_RELEASE_CONTRACT)
create table if not exists public.model_releases (
  id uuid primary key default gen_random_uuid(),
  version text not null unique,
  status text not null default 'draft'
    check (status in ('draft', 'published', 'deprecated', 'revoked')),
  changelog text,
  mobile_model_path text,
  mobile_model_sha256 text,
  firmware_bin_path text,
  firmware_bin_sha256 text,
  manifest_path text,
  manifest_sha256 text,
  feature_schema_version text,
  parity_status text not null default 'not_run'
    check (parity_status in ('not_run', 'passed', 'failed')),
  parity_report jsonb,
  published_at timestamptz,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_model_releases_status
  on public.model_releases (status, created_at desc);

alter table public.model_releases enable row level security;

drop policy if exists "model_releases_select_superadmin" on public.model_releases;
create policy "model_releases_select_superadmin"
  on public.model_releases for select
  to authenticated
  using (public.is_super_admin() or status = 'published');

drop policy if exists "model_releases_write_superadmin" on public.model_releases;
create policy "model_releases_write_superadmin"
  on public.model_releases for all
  to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

-- PSS-10 / locked instruments
create table if not exists public.questionnaires (
  id uuid primary key default gen_random_uuid(),
  type text not null default 'pss10',
  version text not null,
  status text not null default 'active'
    check (status in ('active', 'inactive')),
  locked_instrument boolean not null default true,
  schedule jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (type, version)
);

alter table public.questionnaires enable row level security;

drop policy if exists "questionnaires_select_auth" on public.questionnaires;
create policy "questionnaires_select_auth"
  on public.questionnaires for select
  to authenticated
  using (status = 'active' or public.is_super_admin());

drop policy if exists "questionnaires_write_superadmin" on public.questionnaires;
create policy "questionnaires_write_superadmin"
  on public.questionnaires for all
  to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

create table if not exists public.questionnaire_responses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  questionnaire_id uuid not null references public.questionnaires (id),
  version text not null,
  answers jsonb not null,
  total_score integer not null,
  submitted_at timestamptz not null default now()
);

create index if not exists idx_q_resp_user
  on public.questionnaire_responses (user_id, submitted_at desc);

alter table public.questionnaire_responses enable row level security;

drop policy if exists "q_resp_select_own_or_admin" on public.questionnaire_responses;
create policy "q_resp_select_own_or_admin"
  on public.questionnaire_responses for select
  to authenticated
  using (auth.uid() = user_id or public.is_super_admin());

drop policy if exists "q_resp_insert_own" on public.questionnaire_responses;
create policy "q_resp_insert_own"
  on public.questionnaire_responses for insert
  to authenticated
  with check (auth.uid() = user_id);

-- Prediction feedback review (not auto-training labels)
create table if not exists public.prediction_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  feature_window_id bigint references public.ml_feature_windows (id) on delete set null,
  predicted_label text,
  user_label text,
  note text,
  review_status text not null default 'pending'
    check (review_status in ('pending', 'accepted', 'rejected', 'deferred')),
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_pred_fb_status
  on public.prediction_feedback (review_status, created_at desc);

alter table public.prediction_feedback enable row level security;

drop policy if exists "pred_fb_select_own_or_admin" on public.prediction_feedback;
create policy "pred_fb_select_own_or_admin"
  on public.prediction_feedback for select
  to authenticated
  using (auth.uid() = user_id or public.is_super_admin());

drop policy if exists "pred_fb_insert_own" on public.prediction_feedback;
create policy "pred_fb_insert_own"
  on public.prediction_feedback for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "pred_fb_update_superadmin" on public.prediction_feedback;
create policy "pred_fb_update_superadmin"
  on public.prediction_feedback for update
  to authenticated
  using (public.is_super_admin());

-- Minimal admin audit + settings placeholders
create table if not exists public.admin_audit_logs (
  id bigserial primary key,
  actor_id uuid references auth.users (id),
  action text not null,
  entity_type text,
  entity_id text,
  meta jsonb,
  created_at timestamptz not null default now()
);

alter table public.admin_audit_logs enable row level security;

drop policy if exists "audit_select_superadmin" on public.admin_audit_logs;
create policy "audit_select_superadmin"
  on public.admin_audit_logs for select
  to authenticated
  using (public.is_super_admin());

drop policy if exists "audit_insert_superadmin" on public.admin_audit_logs;
create policy "audit_insert_superadmin"
  on public.admin_audit_logs for insert
  to authenticated
  with check (public.is_super_admin());

create table if not exists public.system_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id)
);

alter table public.system_settings enable row level security;

drop policy if exists "settings_superadmin" on public.system_settings;
create policy "settings_superadmin"
  on public.system_settings for all
  to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());
