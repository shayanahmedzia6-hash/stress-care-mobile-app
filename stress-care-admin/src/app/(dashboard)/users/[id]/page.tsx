import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireSuperAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import type { MlFeatureWindow, Profile } from '@/lib/types';

export default async function UserDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireSuperAdmin();
  const { id } = await params;
  const supabase = await createClient();

  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (!profile) notFound();
  const user = profile as Profile;

  const { data: windows } = await supabase
    .from('ml_feature_windows')
    .select('*')
    .eq('user_id', id)
    .order('captured_at', { ascending: false })
    .limit(50);

  const rows = (windows || []) as MlFeatureWindow[];

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div>
        <Link href="/users" className="text-sm text-teal-800 hover:underline">
          ← Users
        </Link>
        <h1 className="mt-2 text-2xl font-semibold text-slate-900">
          {user.full_name || user.email || 'User'}
        </h1>
        <p className="text-sm text-slate-500">{user.email}</p>
      </div>

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2">
        <div>
          <h2 className="font-semibold text-slate-900">Profile</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Phone</dt>
              <dd>{user.phone || '—'}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Age / Gender</dt>
              <dd>
                {user.age ?? '—'} / {user.gender || '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Data consent</dt>
              <dd>{user.allow_use_data ? 'Yes' : 'No'}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Profile complete</dt>
              <dd>{user.profile_complete ? 'Yes' : 'No'}</dd>
            </div>
          </dl>
        </div>
        <div>
          <h2 className="font-semibold text-slate-900">Device flags</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Dual ML compare</dt>
              <dd>{user.dual_ml_compare ? 'On' : 'Off'}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Bypass sensor filters</dt>
              <dd>{user.bypass_sensor_filters ? 'On' : 'Off'}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Joined</dt>
              <dd>{new Date(user.created_at).toLocaleString()}</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-3">
          <h2 className="font-semibold text-slate-900">Physiological features</h2>
          <p className="text-xs text-slate-500">Latest 50 synced windows</p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Captured</th>
                <th className="px-4 py-3">Label</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Model / FW</th>
                <th className="px-4 py-3">Prob</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                    No feature windows
                  </td>
                </tr>
              ) : (
                rows.map((w) => (
                  <tr key={w.id} className="border-t border-slate-100">
                    <td className="px-4 py-3">
                      {new Date(w.captured_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={
                          w.label === 1 ? 'font-medium text-rose-700' : 'text-slate-700'
                        }
                      >
                        {w.label_text || w.label}
                      </span>
                    </td>
                    <td className="px-4 py-3">{w.source}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {w.model_version || '—'} / {w.device_fw || '—'}
                    </td>
                    <td className="px-4 py-3">
                      {w.probability != null ? w.probability.toFixed(3) : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
