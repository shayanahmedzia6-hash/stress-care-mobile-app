'use client';

import { useActionState } from 'react';
import { publishFirmware, type FirmwareActionState } from '@/app/actions/firmware';

const initial: FirmwareActionState = { ok: false, message: '' };

export function FirmwarePublishForm() {
  const [state, action, pending] = useActionState(publishFirmware, initial);

  return (
    <form action={action} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">Publish band software</h2>
      <p className="text-sm text-slate-500">
        Upload a `.bin` and set version. For stress-model updates, use Models so phone JSON and band .bin stay paired.
      </p>

      <label className="block text-sm">
        <span className="mb-1 block font-medium text-slate-700">Version</span>
        <input
          name="version"
          required
          placeholder="1.4.1"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none ring-teal-600 focus:ring-2"
        />
      </label>

      <label className="block text-sm">
        <span className="mb-1 block font-medium text-slate-700">Notes</span>
        <input
          name="notes"
          placeholder="Optional release notes"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none ring-teal-600 focus:ring-2"
        />
      </label>

      <label className="block text-sm">
        <span className="mb-1 block font-medium text-slate-700">Firmware .bin</span>
        <input
          name="file"
          type="file"
          accept=".bin,application/octet-stream"
          required
          className="w-full text-sm"
        />
      </label>

      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
      >
        {pending ? 'Publishing…' : 'Publish active band software'}
      </button>

      {state.message ? (
        <p
          className={`text-sm ${state.ok ? 'text-teal-800' : 'text-red-700'}`}
        >
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
