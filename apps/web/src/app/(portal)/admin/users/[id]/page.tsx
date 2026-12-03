import { UserDetail } from '@/components/admin/user-detail';

/** One user: account, departments, Admin scope, module access. */
export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <UserDetail key={id} id={id} />;
}
