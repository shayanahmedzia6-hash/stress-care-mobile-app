'use client';

import { useActionState } from 'react';
import { publishModelRelease, type ModelActionState } from '@/app/actions/models';

const initial: ModelActionState = { ok: false, message: '' };

export function ModelPublishForm() {
  const [state, action, pending] = useActionState(publishModelRelease, initial);

  return (
    <form action={action} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">Publish paired model</h2>
      <p className="text-sm text-slate-500">
        Upload <strong>mobile JSON</strong> and <strong>ESP32 .h</strong> together. To release for users, also attach
        the matching band <strong>.bin</strong>. Missing either JSON or .h is rejected.
      </p>

      <label className="block text-sm">
        <span className="mb-1 block font-medium text-slate-700">Version</span>
        <input
          name="version"
          required
          placeholder="rf11-wesad-group-split-v2"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none ring-teal-600 focus:ring-2"
        />
      </label>

      <label className="block text-sm">
        <span className="mb-1 block font-medium text-slate-700">Changelog</span>
        <input
          name="changelog"
          placeholder="Optional notes for users"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none ring-teal-600 focus:ring-2"
        />
      </label>

      <label className="block text-sm">
        <span className="mb-1 block font-medium text-slate-700">Mobile RF JSON (required)</span>
        <input name="mobile_json" type="file" accept=".json,application/json" required className="w-full text-sm" />
      </label>

      <label className="block text-sm">
        <span className="mb-1 block font-medium text-slate-700">ESP32 model .h (required)</span>
        <input name="esp32_header" type="file" accept=".h,text/plain" required className="w-full text-sm" />
      </label>

      <label className="block text-sm">
        <span className="mb-1 block font-medium text-slate-700">Band software .bin (required to publish)</span>
        <input name="firmware_bin" type="file" accept=".bin,application/octet-stream" className="w-full text-sm" />
      </label>

      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" name="as_draft" value="1" className="rounded border-slate-300" />
        Save as draft only (no user notification / install)
      </label>

      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
      >
        {pending ? 'Publishing…' : 'Publish paired release'}
      </button>

      {state.message ? (
        <p className={`text-sm ${state.ok ? 'text-teal-800' : 'text-red-700'}`}>{state.message}</p>
      ) : null}
    </form>
  );
}
