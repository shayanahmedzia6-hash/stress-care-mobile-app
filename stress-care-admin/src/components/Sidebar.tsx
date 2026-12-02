'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from '@/app/actions/auth';

const NAV = [
  { href: '/', label: 'Dashboard' },
  { href: '/models', label: 'Models' },
  { href: '/firmware', label: 'Band software' },
  { href: '/users', label: 'Users' },
  { href: '/features', label: 'Features' },
] as const;

const SOON = [
  'Questionnaires',
  'Feedback',
  'Interventions',
  'Notifications',
  'Settings',
] as const;

export function Sidebar({ email }: { email: string }) {
  const pathname = usePathname();

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-5 py-5">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-700">
          StressCare
        </p>
        <h1 className="mt-1 text-lg font-semibold text-slate-900">Product Admin</h1>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-4">
        {NAV.map((item) => {
          const active =
            item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`block rounded-md px-3 py-2 text-sm font-medium transition ${
                active
                  ? 'bg-teal-50 text-teal-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              {item.label}
            </Link>
          );
        })}

        <p className="px-3 pt-4 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Coming soon
        </p>
        {SOON.map((label) => (
          <span
            key={label}
            className="block cursor-not-allowed rounded-md px-3 py-2 text-sm text-slate-400"
            title="Planned after P0"
          >
            {label}
          </span>
        ))}
      </nav>

      <div className="border-t border-slate-200 px-4 py-4">
        <p className="truncate text-xs text-slate-500">{email}</p>
        <form action={signOut} className="mt-2">
          <button
            type="submit"
            className="text-sm font-medium text-teal-800 hover:underline"
          >
            Sign out
          </button>
        </form>
      </div>
    </aside>
  );
}
