/**
 * Supabase via REST only (no @supabase/supabase-js — Expo Go / Hermes safe).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';

WebBrowser.maybeCompleteAuthSession();

const SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '');
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
const SESSION_KEY = '@stresscare/supabase_session';

/** Must match AndroidManifest / app.json scheme (native APK). */
export const OAUTH_SCHEME = 'com.stresscare.app';
export const OAUTH_CALLBACK_PATH = 'auth/callback';

export function getSupabaseConfig() {
  assertConfig();
  return { url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY };
}

export type SupabaseSession = {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  user: {
    id: string;
    email?: string;
    user_metadata?: Record<string, unknown>;
  };
};

function assertConfig() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Missing EXPO_PUBLIC_SUPABASE_URL / ANON_KEY');
  }
}

function authHeaders(extra?: Record<string, string>) {
  return {
    apikey: SUPABASE_ANON_KEY,
    'Content-Type': 'application/json',
    ...extra,
  };
}

export async function saveSession(session: SupabaseSession | null) {
  if (!session) {
    await AsyncStorage.removeItem(SESSION_KEY);
    return;
  }
  await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export async function loadSession(): Promise<SupabaseSession | null> {
  const raw = await AsyncStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SupabaseSession;
  } catch {
    return null;
  }
}

async function parseError(res: Response): Promise<string> {
  try {
    const body = await res.json();
    return body?.error_description || body?.msg || body?.error || body?.message || res.statusText;
  } catch {
    return res.statusText || `HTTP ${res.status}`;
  }
}

export async function restSignIn(email: string, password: string): Promise<SupabaseSession> {
  assertConfig();
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  const data = await res.json();
  const session: SupabaseSession = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: data.expires_at,
    user: data.user,
  };
  await saveSession(session);
  return session;
}

export async function restSignUp(
  email: string,
  password: string,
  metadata: Record<string, string>
): Promise<SupabaseSession> {
  assertConfig();
  const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ email, password, data: metadata }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  const data = await res.json();
  if (!data.access_token) return restSignIn(email, password);
  const session: SupabaseSession = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: data.expires_at,
    user: data.user,
  };
  await saveSession(session);
  return session;
}

function parseParamsFromUrl(url: string): Record<string, string> {
  const out: Record<string, string> = {};
  const hash = url.includes('#') ? url.split('#')[1] : '';
  const query = url.includes('?') ? url.split('?')[1]?.split('#')[0] : '';
  for (const part of [hash, query]) {
    if (!part) continue;
    for (const pair of part.split('&')) {
      const [k, v] = pair.split('=');
      if (k) out[decodeURIComponent(k)] = decodeURIComponent(v || '');
    }
  }
  return out;
}

async function fetchUser(accessToken: string): Promise<SupabaseSession['user']> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    method: 'GET',
    headers: authHeaders({ Authorization: `Bearer ${accessToken}` }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

/**
 * Google OAuth via Supabase authorize URL + Expo auth session.
 *
 * Supabase Auth → URL Configuration → Redirect URLs must include:
 *   com.stresscare.app://auth/callback
 * (matches AndroidManifest scheme `com.stresscare.app`).
 */
export async function restSignInWithGoogle(): Promise<SupabaseSession> {
  assertConfig();
  const redirectTo = getOAuthRedirectUri();

  const authUrl =
    `${SUPABASE_URL}/auth/v1/authorize?provider=google` +
    `&redirect_to=${encodeURIComponent(redirectTo)}`;

  const result = await Promise.race([
    WebBrowser.openAuthSessionAsync(authUrl, redirectTo),
    new Promise<{ type: 'timeout' }>((resolve) =>
      setTimeout(() => resolve({ type: 'timeout' }), 120_000)
    ),
  ]);

  if (result.type === 'timeout') {
    throw new Error('Google sign-in timed out. Try again.');
  }
  if (result.type === 'cancel' || result.type === 'dismiss') {
    throw new Error('Google sign-in cancelled');
  }
  if (result.type !== 'success' || !('url' in result) || !result.url) {
    throw new Error('Google sign-in failed');
  }

  const params = parseParamsFromUrl(result.url);
  if (params.error) {
    throw new Error(params.error_description || params.error);
  }
  if (!params.access_token) {
    throw new Error(
      'No access token returned. Add this redirect URL in Supabase Auth → URL Configuration: ' +
        redirectTo
    );
  }

  const user = await fetchUser(params.access_token);
  const session: SupabaseSession = {
    access_token: params.access_token,
    refresh_token: params.refresh_token || '',
    expires_at: params.expires_in
      ? Math.floor(Date.now() / 1000) + Number(params.expires_in)
      : undefined,
    user,
  };
  await saveSession(session);
  return session;
}

export function getOAuthRedirectUri(): string {
  return AuthSession.makeRedirectUri({
    scheme: OAUTH_SCHEME,
    path: OAUTH_CALLBACK_PATH,
  });
}

export async function restSignOut(): Promise<void> {
  const session = await loadSession();
  await saveSession(null);
  if (!session?.access_token) return;
  try {
    assertConfig();
    await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
      method: 'POST',
      headers: authHeaders({ Authorization: `Bearer ${session.access_token}` }),
    });
  } catch {
    // ignore
  }
}

export async function restRefreshSession(): Promise<SupabaseSession | null> {
  assertConfig();
  const session = await loadSession();
  if (!session?.refresh_token) return session;
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  });
  if (!res.ok) return session;
  const data = await res.json();
  if (!data?.access_token) return session;
  const next: SupabaseSession = {
    access_token: data.access_token,
    refresh_token: data.refresh_token || session.refresh_token,
    expires_at: data.expires_at,
    user: data.user || session.user,
  };
  await saveSession(next);
  return next;
}

export async function restUpsertProfile(row: Record<string, unknown>): Promise<void> {
  assertConfig();
  let session = await loadSession();
  if (!session?.access_token) {
    throw new Error('Not signed in — please sign in again');
  }
  const expired =
    typeof session.expires_at === 'number' && session.expires_at * 1000 < Date.now() + 30_000;
  if (expired) {
    session = (await restRefreshSession()) || session;
  }
  if (!session?.access_token) {
    throw new Error('Session expired — please sign in again');
  }
  const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?on_conflict=id`, {
    method: 'POST',
    headers: {
      ...authHeaders({
        Authorization: `Bearer ${session.access_token}`,
        Prefer: 'resolution=merge-duplicates,return=minimal',
      }),
    },
    body: JSON.stringify(row),
  });
  if (!res.ok) {
    throw new Error(await parseError(res));
  }
}

export type ProfileRow = {
  id: string;
  email?: string | null;
  full_name?: string | null;
  age?: number | null;
  gender?: string | null;
  allow_use_data?: boolean;
  is_super_admin?: boolean;
  dual_ml_compare?: boolean;
  bypass_sensor_filters?: boolean;
  profile_complete?: boolean;
};

/** Upload feature+label windows only (not vitals). Returns inserted count. */
export async function restUploadFeatureWindows(
  rows: {
    captured_at: string;
    features: number[];
    label: number;
    label_text: string;
    probability: number | null;
    source: string;
    model_version?: string | null;
    device_fw?: string | null;
  }[]
): Promise<number> {
  if (!rows.length) return 0;
  assertConfig();
  const session = await loadSession();
  if (!session?.access_token || !session.user?.id) {
    throw new Error('Not signed in');
  }
  const payload = rows.map((r) => ({
    user_id: session.user.id,
    captured_at: r.captured_at,
    features: r.features,
    label: r.label,
    label_text: r.label_text,
    probability: r.probability,
    source: r.source,
    model_version: r.model_version ?? null,
    device_fw: r.device_fw ?? null,
  }));
  const res = await fetch(`${SUPABASE_URL}/rest/v1/ml_feature_windows`, {
    method: 'POST',
    headers: {
      ...authHeaders({
        Authorization: `Bearer ${session.access_token}`,
        Prefer: 'return=minimal',
      }),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return payload.length;
}

export type FirmwareReleaseRow = {
  id: string;
  version: string;
  notes: string | null;
  download_url: string;
  file_size: number | null;
  sha256: string | null;
  active: boolean;
  created_at: string;
};

export async function restFetchActiveFirmware(): Promise<FirmwareReleaseRow | null> {
  assertConfig();
  const session = await loadSession();
  if (!session?.access_token) return null;
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/firmware_releases?active=eq.true&order=created_at.desc&limit=1`,
    {
      method: 'GET',
      headers: authHeaders({ Authorization: `Bearer ${session.access_token}` }),
    }
  );
  if (!res.ok) {
    console.warn('[supabase] firmware fetch failed', res.status);
    return null;
  }
  const rows = (await res.json()) as FirmwareReleaseRow[];
  return rows?.[0] ?? null;
}

export type ModelReleaseRow = {
  id: string;
  version: string;
  status: string;
  active: boolean;
  changelog: string | null;
  mobile_download_url: string | null;
  mobile_model_sha256: string | null;
  firmware_download_url: string | null;
  firmware_bin_sha256: string | null;
  published_at: string | null;
};

/** Current published paired model (JSON + matching .bin). */
export async function restFetchActiveModelRelease(): Promise<ModelReleaseRow | null> {
  assertConfig();
  const session = await loadSession();
  if (!session?.access_token) return null;
  const select =
    'id,version,status,active,changelog,mobile_download_url,mobile_model_sha256,firmware_download_url,firmware_bin_sha256,published_at';
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/model_releases?active=eq.true&status=eq.published&order=published_at.desc&limit=1&select=${select}`,
    {
      method: 'GET',
      headers: authHeaders({ Authorization: `Bearer ${session.access_token}` }),
    }
  );
  if (!res.ok) {
    console.warn('[supabase] model_releases fetch failed', res.status);
    return null;
  }
  const rows = (await res.json()) as ModelReleaseRow[];
  return rows?.[0] ?? null;
}

/** Super-admin: publish a new active release (deactivates previous). */
export async function restPublishFirmware(row: {
  version: string;
  download_url: string;
  notes?: string;
  file_size?: number;
  sha256?: string;
}): Promise<void> {
  assertConfig();
  const session = await loadSession();
  if (!session?.access_token || !session.user?.id) {
    throw new Error('Not signed in');
  }
  // Deactivate old
  await fetch(`${SUPABASE_URL}/rest/v1/firmware_releases?active=eq.true`, {
    method: 'PATCH',
    headers: authHeaders({
      Authorization: `Bearer ${session.access_token}`,
      Prefer: 'return=minimal',
    }),
    body: JSON.stringify({ active: false }),
  });
  const res = await fetch(`${SUPABASE_URL}/rest/v1/firmware_releases`, {
    method: 'POST',
    headers: authHeaders({
      Authorization: `Bearer ${session.access_token}`,
      Prefer: 'return=minimal',
    }),
    body: JSON.stringify({
      version: row.version,
      download_url: row.download_url,
      notes: row.notes ?? null,
      file_size: row.file_size ?? null,
      sha256: row.sha256 ?? null,
      active: true,
      created_by: session.user.id,
    }),
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function restFetchProfile(): Promise<ProfileRow | null> {
  assertConfig();
  const session = await loadSession();
  if (!session?.access_token || !session.user?.id) return null;
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(session.user.id)}&select=id,email,full_name,age,gender,allow_use_data,is_super_admin,dual_ml_compare,bypass_sensor_filters,profile_complete`,
    {
      method: 'GET',
      headers: authHeaders({
        Authorization: `Bearer ${session.access_token}`,
      }),
    }
  );
  if (!res.ok) {
    console.warn('[supabase] profile fetch failed', res.status);
    return null;
  }
  const rows = (await res.json()) as ProfileRow[];
  return rows?.[0] ?? null;
}
