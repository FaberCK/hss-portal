import { Suspense } from 'react';
import { AuditView } from '@/components/admin/audit-view';
import { PageSkeleton } from '@/components/portal/states';

/** Audit log; filters come from the query string (hence the Suspense boundary). */
export default function AuditPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AuditView />
    </Suspense>
  );
}
