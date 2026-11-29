'use client';

import { useState, useTransition } from 'react';
import { setActiveRelease } from '@/app/actions/firmware';

export function ActivateReleaseButton({
  releaseId,
  active,
}: {
  releaseId: string;
  active: boolean;
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState('');

  if (active) {
    return (
      <span className="rounded-full bg-teal-100 px-2.5 py-1 text-xs font-semibold text-teal-800">
        Active
      </span>
    );
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await setActiveRelease(releaseId);
            setMsg(res.message);
          })
        }
        className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
      >
        {pending ? '…' : 'Set active'}
      </button>
      {msg ? <span className="text-[11px] text-slate-500">{msg}</span> : null}
    </div>
  );
}
