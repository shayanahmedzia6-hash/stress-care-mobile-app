/**
 * StressCare — Super Admin
 *
 * Settings mein admin toggles sirf is email pe:
 *  - Dual ML compare (phone + device)
 *  - Bypass OLED sensor filters
 *
 * Password comes from env (never commit real values).
 */

export const SUPER_ADMIN = {
  email: (process.env.EXPO_PUBLIC_SUPER_ADMIN_EMAIL ?? 'superadmin@stresscare.app').trim(),
  password: process.env.EXPO_PUBLIC_SUPER_ADMIN_PASSWORD ?? '',
  displayName: 'Super Admin',
  firstName: 'Super',
  lastName: 'Admin',
} as const;

export function isSuperAdminEmail(email: string): boolean {
  return email.trim().toLowerCase() === SUPER_ADMIN.email.toLowerCase();
}

/** Local password check before calling Supabase (bootstrap / guard). */
export function matchesSuperAdmin(email: string, password: string): boolean {
  if (!SUPER_ADMIN.password) return false;
  return isSuperAdminEmail(email) && password === SUPER_ADMIN.password;
}
