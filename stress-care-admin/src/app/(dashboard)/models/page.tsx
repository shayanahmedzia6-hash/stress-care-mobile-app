import { ModelPublishForm } from '@/components/ModelPublishForm';
import { requireSuperAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

type ModelReleaseRow = {
  id: string;
  version: string;
  status: string;
  changelog: string | null;
  active: boolean;
  mobile_model_sha256: string | null;
  esp32_header_sha256: string | null;
  firmware_bin_sha256: string | null;
  mobile_download_url: string | null;
  firmware_download_url: string | null;
  published_at: string | null;
  created_at: string;
};

export default async function ModelsPage() {
  await requireSuperAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('model_releases')
    .select(
      'id,version,status,changelog,active,mobile_model_sha256,esp32_header_sha256,firmware_bin_sha256,mobile_download_url,firmware_download_url,published_at,created_at'
    )
    .order('created_at', { ascending: false });

  const rows = (data || []) as ModelReleaseRow[];

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900">Model releases</h1>
        <p className="mt-1 text-sm text-slate-500">
          Paired StressCare RF for phone (JSON) + ESP32 source (.h). Users only install when a matching band .bin is
          included.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <ModelPublishForm />

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-3">
            <h2 className="font-semibold text-slate-900">History</h2>
            {error ? <p className="mt-1 text-sm text-red-600">{error.message}</p> : null}
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Version</th>
                  <th className="px-4 py-3">Artifacts</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                      No model releases yet
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.id} className="border-t border-slate-100">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{r.version}</div>
                        {r.changelog ? <div className="text-xs text-slate-500">{r.changelog}</div> : null}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <div>JSON {r.mobile_model_sha256 ? r.mobile_model_sha256.slice(0, 10) : '—'}…</div>
                        <div>.h {r.esp32_header_sha256 ? r.esp32_header_sha256.slice(0, 10) : '—'}…</div>
                        <div>.bin {r.firmware_bin_sha256 ? r.firmware_bin_sha256.slice(0, 10) : 'missing'}…</div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {new Date(r.published_at || r.created_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {r.active ? (
                          <span className="rounded-full bg-teal-100 px-2 py-0.5 text-xs font-semibold text-teal-800">
                            active
                          </span>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                            {r.status}
                          </span>
                        )}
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
