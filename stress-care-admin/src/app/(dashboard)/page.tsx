import { StatCard } from '@/components/StatCard';
import { requireSuperAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export default async function DashboardPage() {
  await requireSuperAdmin();
  const supabase = await createClient();
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const [
    { count: userCount },
    { count: windows24h },
    { count: stress24h },
    { data: activeFw },
  ] = await Promise.all([
    supabase.from('profiles').select('*', { count: 'exact', head: true }),
    supabase
      .from('ml_feature_windows')
      .select('*', { count: 'exact', head: true })
      .gte('captured_at', since),
    supabase
      .from('ml_feature_windows')
      .select('*', { count: 'exact', head: true })
      .gte('captured_at', since)
      .eq('label', 1),
    supabase
      .from('firmware_releases')
      .select('version')
      .eq('active', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const nonStress = (windows24h ?? 0) - (stress24h ?? 0);

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900">Dashboard</h1>
        <p className="mt-1 text-sm text-slate-500">
          Live product overview from Supabase.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Users" value={userCount ?? 0} />
        <StatCard label="Feature windows (24h)" value={windows24h ?? 0} />
        <StatCard
          label="Stress / Non-stress (24h)"
          value={`${stress24h ?? 0} / ${Math.max(nonStress, 0)}`}
        />
        <StatCard
          label="Active firmware"
          value={activeFw?.version || '—'}
          hint="Published for band OTA"
        />
      </div>
    </div>
  );
}
