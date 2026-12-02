import { ActivateReleaseButton } from '@/components/ActivateReleaseButton';
import { FirmwarePublishForm } from '@/components/FirmwarePublishForm';
import { requireSuperAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import type { FirmwareRelease } from '@/lib/types';

function formatBytes(n: number | null) {
  if (n == null) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export default async function FirmwarePage() {
  await requireSuperAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('firmware_releases')
    .select('*')
    .order('created_at', { ascending: false });

  const releases = (data || []) as FirmwareRelease[];

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900">Band software</h1>
        <p className="mt-1 text-sm text-slate-500">
          Upload ESP32 `.bin` packages. Prefer publishing paired models under Models (JSON + .h + .bin together).
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <FirmwarePublishForm />

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-3">
            <h2 className="font-semibold text-slate-900">Release history</h2>
            {error ? (
              <p className="mt-1 text-sm text-red-600">{error.message}</p>
            ) : null}
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Version</th>
                  <th className="px-4 py-3">Size</th>
                  <th className="px-4 py-3">SHA-256</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {releases.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      No releases yet
                    </td>
                  </tr>
                ) : (
                  releases.map((r) => (
                    <tr key={r.id} className="border-t border-slate-100">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{r.version}</div>
                        {r.notes ? (
                          <div className="text-xs text-slate-500">{r.notes}</div>
                        ) : null}
                        <a
                          href={r.download_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-teal-700 hover:underline"
                        >
                          download
                        </a>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{formatBytes(r.file_size)}</td>
                      <td className="max-w-[140px] truncate px-4 py-3 font-mono text-xs text-slate-500">
                        {r.sha256 || '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {new Date(r.created_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <ActivateReleaseButton releaseId={r.id} active={r.active} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
