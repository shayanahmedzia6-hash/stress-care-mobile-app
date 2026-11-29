import Link from 'next/link';
import { requireSuperAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import type { MlFeatureWindow } from '@/lib/types';

function hrefFor(source?: string, label?: string) {
  const q = new URLSearchParams();
  if (source) q.set('source', source);
  if (label) q.set('label', label);
  const s = q.toString();
  return s ? `/features?${s}` : '/features';
}

export default async function FeaturesPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string; label?: string }>;
}) {
  await requireSuperAdmin();
  const params = await searchParams;
  const supabase = await createClient();

  let query = supabase
    .from('ml_feature_windows')
    .select('*')
    .order('captured_at', { ascending: false })
    .limit(100);

  if (params.source === 'device' || params.source === 'phone') {
    query = query.eq('source', params.source);
  }
  if (params.label === '0' || params.label === '1') {
    query = query.eq('label', Number(params.label));
  }

  const { data, error } = await query;
  const rows = (data || []) as MlFeatureWindow[];

  const chip = (href: string, label: string, active: boolean) => (
    <Link
      href={href}
      className={`rounded-full px-3 py-1 text-xs font-medium ${
        active
          ? 'bg-teal-700 text-white'
          : 'border border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
      }`}
    >
      {label}
    </Link>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900">Feature windows</h1>
        <p className="mt-1 text-sm text-slate-500">
          Recent synced 60s feature + label rows (global).
        </p>
      </header>

      <div className="flex flex-wrap gap-2">
        {chip(hrefFor(undefined, params.label), 'All sources', !params.source)}
        {chip(hrefFor('phone', params.label), 'Phone', params.source === 'phone')}
        {chip(hrefFor('device', params.label), 'Device', params.source === 'device')}
        {chip(hrefFor(params.source, '1'), 'Stress', params.label === '1')}
        {chip(hrefFor(params.source, '0'), 'Non-stress', params.label === '0')}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {error ? (
          <p className="px-5 py-4 text-sm text-red-600">{error.message}</p>
        ) : null}
        <table className="min-w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Captured</th>
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Label</th>
              <th className="px-4 py-3">Source</th>
              <th className="px-4 py-3">Model / FW</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.id} className="border-t border-slate-100">
                <td className="px-4 py-3">
                  {new Date(w.captured_at).toLocaleString()}
                </td>
                <td className="px-4 py-3">
                  <Link
                    href={`/users/${w.user_id}`}
                    className="font-mono text-xs text-teal-800 hover:underline"
                  >
                    {w.user_id.slice(0, 8)}…
                  </Link>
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
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
