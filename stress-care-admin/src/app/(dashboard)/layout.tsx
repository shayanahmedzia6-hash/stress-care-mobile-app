import { Sidebar } from '@/components/Sidebar';
import { requireSuperAdmin } from '@/lib/auth';

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { profile } = await requireSuperAdmin();

  return (
    <div className="flex min-h-screen">
      <Sidebar email={profile.email || 'admin'} />
      <main className="flex-1 overflow-auto p-6 md:p-8">{children}</main>
    </div>
  );
}
