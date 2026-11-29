import { signIn } from '@/app/actions/auth';

const ERRORS: Record<string, string> = {
  missing: 'Email and password are required.',
  auth: 'Invalid email or password.',
  not_admin: 'This account is not a product admin.',
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const error = params.error ? ERRORS[params.error] || 'Sign-in failed.' : null;

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4">
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse at 20% 20%, #ccfbf1 0%, transparent 50%), radial-gradient(ellipse at 80% 80%, #e2e8f0 0%, transparent 45%), linear-gradient(160deg, #f8fafc, #ecfdf5)',
        }}
      />
      <div className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white/90 p-8 shadow-lg backdrop-blur">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-teal-700">
          StressCare
        </p>
        <h1 className="mt-2 text-2xl font-semibold text-slate-900">Product Admin</h1>
        <p className="mt-2 text-sm text-slate-500">
          Sign in with a super-admin account to manage firmware, users, and feature data.
        </p>

        {error ? (
          <p className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        ) : null}

        <form action={signIn} className="mt-6 space-y-4">
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">Email</span>
            <input
              name="email"
              type="email"
              required
              autoComplete="username"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none ring-teal-600 focus:ring-2"
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">Password</span>
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none ring-teal-600 focus:ring-2"
            />
          </label>
          <button
            type="submit"
            className="w-full rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
          >
            Sign in
          </button>
        </form>
      </div>
    </main>
  );
}
