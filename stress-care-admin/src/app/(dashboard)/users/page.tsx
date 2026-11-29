import Link from 'next/link';
import { requireSuperAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import type { Profile } from '@/lib/types';

export default async function UsersPage() {
  await requireSuperAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false });

  const users = (data || []) as Profile[];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900">Users</h1>
        <p className="mt-1 text-sm text-slate-500">
          Mobile sign-ups and consent flags from `profiles`.
        </p>
      </header>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {error ? (
          <p className="px-5 py-4 text-sm text-red-600">{error.message}</p>
        ) : null}
        <table className="min-w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Consent</th>
              <th className="px-4 py-3">Profile</th>
              <th className="px-4 py-3">Joined</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t border-slate-100 hover:bg-slate-50/80">
                <td className="px-4 py-3">
                  <Link
                    href={`/users/${u.id}`}
                    className="font-medium text-teal-800 hover:underline"
                  >
                    {u.full_name || u.email || u.id.slice(0, 8)}
                  </Link>
                  <div className="text-xs text-slate-500">{u.email}</div>
                  {u.is_super_admin ? (
                    <span className="mt-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                      SUPER ADMIN
                    </span>
                  ) : null}
                </td>
                <td className="px-4 py-3">
                  {u.allow_use_data ? (
                    <span className="text-teal-700">Allowed</span>
                  ) : (
                    <span className="text-slate-400">No</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  {u.profile_complete ? 'Complete' : 'Incomplete'}
                </td>
                <td className="px-4 py-3 text-slate-600">
                  {new Date(u.created_at).toLocaleDateString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
