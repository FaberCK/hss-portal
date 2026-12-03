import { SubsystemHost } from '@/components/portal/subsystem-host';

/** Every subsystem page: `/s/<key>/...` is rendered by the subsystem's frontend module. */
export default async function SubsystemPage({
  params,
}: {
  params: Promise<{ subsystem: string; path?: string[] }>;
}) {
  const { subsystem, path } = await params;
  return <SubsystemHost subsystemKey={subsystem} path={path ?? []} />;
}
