'use client';

import {
  AuditAction,
  type AuditEntityType,
  auditEntityTypeSchema,
  type AuditLog,
  type ListAuditLogsQuery,
  type Paginated,
} from '@portal/shared';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { Fragment, useId, useMemo, useState } from 'react';
import { PageHeader } from '@/components/admin/page-header';
import { Pagination } from '@/components/admin/pagination';
import { LoadError, PageSkeleton, StateMessage } from '@/components/portal/states';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, Td, Th } from '@/components/ui/table';
import { adminKeys } from '@/lib/admin/queries';
import { api, unwrap } from '@/lib/api/client';
import { useErrorMessage } from '@/lib/use-error-message';

const PAGE_SIZE = 50;
/** Snapshot columns of an entry's details. */
const SIDES = ['before', 'after'] as const;
const ACTIONS: readonly string[] = Object.values(AuditAction);

/** Filters as kept in the URL (`/admin/audit?entityType=USER&entityId=...`). */
type Filters = Partial<
  Pick<ListAuditLogsQuery, 'action' | 'entityType' | 'entityId' | 'actorUserId'> & {
    from: string;
    to: string;
    page: string;
  }
>;
const FILTER_KEYS = [
  'action',
  'entityType',
  'entityId',
  'actorUserId',
  'from',
  'to',
  'page',
] as const;

/**
 * Translated label of an audit action code (`user.created` → `admin.audit.actions.user.created`);
 * codes added later without a translation show a generic label with the code.
 */
function useActionLabel(): (action: string) => string {
  const t = useTranslations('admin.audit');
  return (action) =>
    t.has(`actions.${action}` as 'actions.user.created')
      ? t(`actions.${action}` as 'actions.user.created')
      : t('unknownAction', { code: action });
}

/**
 * Audit log screen (plan.md section 11): entries newest first with filters by event,
 * object type, date range, object and actor. Filters live in the URL so other screens
 * can link to an object's history. Admins get only entries about their scope (API).
 */
export function AuditView() {
  const t = useTranslations('admin');
  const errorMessage = useErrorMessage();
  const actionLabel = useActionLabel();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const ids = { action: useId(), type: useId(), from: useId(), to: useId() };

  const filters: Filters = Object.fromEntries(
    FILTER_KEYS.flatMap((key) => {
      const value = params.get(key);
      return value ? [[key, value]] : [];
    }),
  );
  const page = Number(filters.page ?? '1') || 1;
  const setFilters = (next: Filters): void => {
    const merged = { ...filters, ...next, page: next.page };
    const search = new URLSearchParams(
      Object.entries(merged).filter((entry): entry is [string, string] => Boolean(entry[1])),
    );
    router.replace(search.size ? `${pathname}?${search.toString()}` : pathname);
  };

  const query = {
    action: filters.action,
    entityType: filters.entityType,
    entityId: filters.entityId,
    actorUserId: filters.actorUserId,
    // Dates are picked in the user's calendar; the day boundaries are local midnights.
    from: filters.from ? new Date(`${filters.from}T00:00:00`).toISOString() : undefined,
    to: filters.to ? nextDay(filters.to) : undefined,
    page,
    pageSize: PAGE_SIZE,
  };
  const entries = useQuery({
    queryKey: adminKeys.audit(query),
    queryFn: (): Promise<Paginated<AuditLog>> =>
      unwrap(api.GET('/api/v1/audit-logs', { params: { query } })),
    placeholderData: (previous) => previous,
  });
  const sortedActions = useMemo(
    () => [...ACTIONS].sort((a, b) => actionLabel(a).localeCompare(actionLabel(b))),
    [actionLabel],
  );
  const subject = entries.data?.items.find((e) => e.entityId === filters.entityId);
  const actor = entries.data?.items.find((e) => e.actor?.id === filters.actorUserId)?.actor;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('audit.title')} description={t('audit.description')} />
      <form
        role="search"
        aria-label={t('audit.filters.label')}
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(event) => event.preventDefault()}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.action}>{t('audit.filters.action')}</Label>
          <NativeSelect
            id={ids.action}
            value={filters.action ?? ''}
            onChange={(e) => setFilters({ action: e.target.value || undefined })}
          >
            <option value="">{t('common.any')}</option>
            {sortedActions.map((action) => (
              <option key={action} value={action}>
                {actionLabel(action)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.type}>{t('audit.filters.entityType')}</Label>
          <NativeSelect
            id={ids.type}
            value={filters.entityType ?? ''}
            onChange={(e) =>
              setFilters({
                entityType: (e.target.value || undefined) as AuditEntityType | undefined,
                entityId: undefined,
              })
            }
          >
            <option value="">{t('common.any')}</option>
            {auditEntityTypeSchema.options.map((type) => (
              <option key={type} value={type}>
                {t(`audit.entityTypes.${type}`)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.from}>{t('audit.filters.from')}</Label>
          <Input
            id={ids.from}
            type="date"
            value={filters.from ?? ''}
            onChange={(e) => setFilters({ from: e.target.value || undefined })}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.to}>{t('audit.filters.to')}</Label>
          <Input
            id={ids.to}
            type="date"
            value={filters.to ?? ''}
            onChange={(e) => setFilters({ to: e.target.value || undefined })}
          />
        </div>
      </form>
      {filters.entityId || filters.actorUserId || Object.keys(filters).length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {filters.entityId ? (
            <FilterChip
              label={t('audit.filters.entityValue', {
                name: subject?.entityName ?? filters.entityId,
              })}
              onClear={() => setFilters({ entityId: undefined })}
            />
          ) : null}
          {filters.actorUserId ? (
            <FilterChip
              label={t('audit.filters.actorValue', {
                name: actor ? `${actor.firstName} ${actor.lastName}` : filters.actorUserId,
              })}
              onClear={() => setFilters({ actorUserId: undefined })}
            />
          ) : null}
          <Button variant="link" size="sm" onClick={() => router.replace(pathname)}>
            {t('common.actions.clear')}
          </Button>
        </div>
      ) : null}

      {entries.isPending ? (
        <PageSkeleton />
      ) : entries.isError ? (
        <LoadError message={errorMessage(entries.error)} onRetry={() => void entries.refetch()} />
      ) : entries.data.items.length === 0 ? (
        <StateMessage
          headingLevel="h2"
          action={null}
          title={t('audit.title')}
          description={t('audit.empty')}
        />
      ) : (
        <>
          <AuditTable
            entries={entries.data.items}
            busy={entries.isFetching}
            onActor={(id) => setFilters({ actorUserId: id })}
            onEntity={(type, id) =>
              setFilters({ entityType: type as AuditEntityType, entityId: id })
            }
          />
          <Pagination
            page={entries.data.page}
            pageSize={entries.data.pageSize}
            total={entries.data.total}
            onPageChange={(next) => setFilters({ page: String(next) })}
          />
        </>
      )}
    </div>
  );
}

/** ISO start of the day after `date` (`YYYY-MM-DD`), as the exclusive upper bound. */
function nextDay(date: string): string {
  const day = new Date(`${date}T00:00:00`);
  day.setDate(day.getDate() + 1);
  return day.toISOString();
}

function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  const t = useTranslations('admin.common.actions');
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-border py-0.5 ps-3 pe-1">
      {label}
      <Button
        variant="ghost"
        size="icon"
        className="size-6"
        aria-label={t('removeNamed', { name: label })}
        onClick={onClear}
      >
        <X />
      </Button>
    </span>
  );
}

/** Props of {@link AuditTable}. */
interface AuditTableProps {
  entries: AuditLog[];
  busy: boolean;
  onActor: (id: string) => void;
  onEntity: (type: string, id: string) => void;
}

function AuditTable({ entries, busy, onActor, onEntity }: AuditTableProps) {
  const t = useTranslations('admin');
  const format = useFormatter();
  const actionLabel = useActionLabel();
  const [open, setOpen] = useState<string | null>(null);
  const typeLabel = (type: string): string =>
    (auditEntityTypeSchema.options as readonly string[]).includes(type)
      ? t(`audit.entityTypes.${type as AuditEntityType}`)
      : type;

  return (
    <Table aria-busy={busy}>
      <thead>
        <tr>
          <Th>{t('audit.columns.time')}</Th>
          <Th>{t('audit.columns.actor')}</Th>
          <Th>{t('audit.columns.action')}</Th>
          <Th>{t('audit.columns.entity')}</Th>
          <Th>
            <span className="sr-only">{t('common.actions.showDetails')}</span>
          </Th>
        </tr>
      </thead>
      <tbody>
        {entries.map((entry) => {
          const expanded = open === entry.id;
          const detailsId = `audit-${entry.id}`;
          return (
            <Fragment key={entry.id}>
              <tr>
                <Td className="whitespace-nowrap">
                  {format.dateTime(new Date(entry.createdAt), {
                    dateStyle: 'medium',
                    timeStyle: 'medium',
                  })}
                </Td>
                <Td>
                  {entry.actor ? (
                    <Button
                      variant="link"
                      size="sm"
                      className="h-auto px-0"
                      onClick={() => onActor(entry.actor!.id)}
                    >
                      {entry.actor.firstName} {entry.actor.lastName}
                    </Button>
                  ) : (
                    <span className="text-muted-foreground">{t('audit.system')}</span>
                  )}
                </Td>
                <Td>{actionLabel(entry.action)}</Td>
                <Td>
                  <span className="text-xs text-muted-foreground">
                    {typeLabel(entry.entityType)}
                  </span>{' '}
                  {entry.entityId ? (
                    <Button
                      variant="link"
                      size="sm"
                      className="h-auto px-0"
                      onClick={() => onEntity(entry.entityType, entry.entityId!)}
                    >
                      {entry.entityName ?? entry.entityId.slice(0, 8)}
                    </Button>
                  ) : null}
                </Td>
                <Td>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-expanded={expanded}
                    aria-controls={detailsId}
                    onClick={() => setOpen(expanded ? null : entry.id)}
                  >
                    {expanded ? t('common.actions.hideDetails') : t('common.actions.showDetails')}
                  </Button>
                </Td>
              </tr>
              <tr id={detailsId} hidden={!expanded}>
                <Td colSpan={5} className="bg-muted/40">
                  {expanded ? <AuditDetails entry={entry} /> : null}
                </Td>
              </tr>
            </Fragment>
          );
        })}
      </tbody>
    </Table>
  );
}

/** Before/after snapshots (technical field names, shown as JSON) and the origin. */
function AuditDetails({ entry }: { entry: AuditLog }) {
  const t = useTranslations('admin.audit');
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 md:grid-cols-2">
        {SIDES.map((side) =>
          entry[side] !== null ? (
            <div key={side} className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted-foreground">
                {side === 'before' ? t('before') : t('after')}
              </span>
              <pre
                className="max-h-64 overflow-auto rounded-md border border-border bg-background p-2 text-xs"
                dir="ltr"
              >
                {JSON.stringify(entry[side], null, 2)}
              </pre>
            </div>
          ) : null,
        )}
      </div>
      {entry.ip ? (
        <p className="text-xs text-muted-foreground">
          {t('origin', { ip: entry.ip })} {entry.userAgent}
        </p>
      ) : null}
    </div>
  );
}
