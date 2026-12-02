import { SUPER_ADMIN, isSuperAdminEmail } from '../config/superAdmin';
import {
  loadSession,
  restSignIn,
  restSignInWithGoogle,
  restSignOut,
  restSignUp,
  restUpsertProfile,
  type SupabaseSession,
} from '../lib/supabase';

export type AuthResult = {
  ok: boolean;
  error?: string;
  userId?: string;
  email?: string;
  name?: string;
  isSuperAdmin?: boolean;
};

function displayNameFromMeta(meta: Record<string, unknown> | undefined, email: string): string {
  const full = typeof meta?.full_name === 'string' ? meta.full_name.trim() : '';
  if (full) return full;
  const name = typeof meta?.name === 'string' ? meta.name.trim() : '';
  if (name) return name;
  if (isSuperAdminEmail(email)) return SUPER_ADMIN.displayName;
  return email.split('@')[0] || 'User';
}

function sessionToResult(session: SupabaseSession): AuthResult {
  const email = (session.user?.email || '').toLowerCase();
  const name = displayNameFromMeta(session.user?.user_metadata, email);
  return {
    ok: true,
    userId: session.user.id,
    email,
    name,
    isSuperAdmin: isSuperAdminEmail(email),
  };
}

/** Ensure a profiles row exists after sign-up / sign-in. */
export async function ensureProfile(params: {
  userId: string;
  email: string;
  fullName?: string;
  phone?: string;
}): Promise<void> {
  const isAdmin = isSuperAdminEmail(params.email);
  try {
    await restUpsertProfile({
      id: params.userId,
      email: params.email.toLowerCase(),
      full_name: params.fullName || (isAdmin ? SUPER_ADMIN.displayName : null),
      first_name: isAdmin ? SUPER_ADMIN.firstName : null,
      last_name: isAdmin ? SUPER_ADMIN.lastName : null,
      phone: params.phone || null,
      is_super_admin: isAdmin,
      updated_at: new Date().toISOString(),
    });
  } catch (e) {
    // Don't block auth if profile bootstrap fails — ProfileCompleteScreen will retry.
    console.warn('[auth] ensureProfile failed', e);
  }
}

export async function signInWithEmail(email: string, password: string): Promise<AuthResult> {
  const trimmed = email.trim().toLowerCase();
  try {
    const session = await restSignIn(trimmed, password);
    const result = sessionToResult(session);
    await ensureProfile({
      userId: result.userId!,
      email: trimmed,
      fullName: result.name,
    });
    return result;
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Sign in failed' };
  }
}

export async function signUpWithEmail(params: {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
}): Promise<AuthResult> {
  const trimmed = params.email.trim().toLowerCase();

  if (isSuperAdminEmail(trimmed) && params.password !== SUPER_ADMIN.password) {
    return { ok: false, error: 'Invalid super admin password' };
  }

  try {
    const session = await restSignUp(trimmed, params.password, {
      full_name: params.fullName.trim(),
      phone: params.phone || '',
    });
    const result = sessionToResult(session);
    await ensureProfile({
      userId: result.userId!,
      email: trimmed,
      fullName: params.fullName.trim(),
      phone: params.phone,
    });
    return {
      ...result,
      name: params.fullName.trim() || result.name,
      isSuperAdmin: isSuperAdminEmail(trimmed),
    };
  } catch (e: any) {
    const msg = e?.message || 'Sign up failed';
    if (/confirm|verify|email/i.test(msg) && !/password|credentials|invalid/i.test(msg)) {
      return {
        ok: false,
        error:
          'Check your email to confirm the account, then sign in. (Or disable email confirm in Supabase Auth for testing.)',
      };
    }
    return { ok: false, error: msg };
  }
}

export async function signInWithGoogle(): Promise<AuthResult> {
  try {
    const session = await restSignInWithGoogle();
    const result = sessionToResult(session);
    await ensureProfile({
      userId: result.userId!,
      email: result.email || '',
      fullName: result.name,
    });
    return result;
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Google sign-in failed' };
  }
}

export async function signOut(): Promise<void> {
  await restSignOut();
}

export async function getCurrentSessionAuth(): Promise<AuthResult | null> {
  const session = await loadSession();
  if (!session?.user?.id || !session.access_token) return null;
  return sessionToResult(session);
}
