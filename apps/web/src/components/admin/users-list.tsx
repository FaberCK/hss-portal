'use client';

import { globalRoleSchema, type ListUsersQuery, userStatusSchema } from '@portal/shared';
import { Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { useId, useMemo, useState } from 'react';
import { PageHeader } from '@/components/admin/page-header';
import { Pagination } from '@/components/admin/pagination';
import { UserStatusBadge } from '@/components/admin/status-badge';
import { LoadError, PageSkeleton, StateMessage } from '@/components/portal/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, NativeSelect } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, Td, Th } from '@/components/ui/table';
import { useOrgTree, useUsers } from '@/lib/admin/queries';
import { catalogDepartments, indexTree, unitLabel } from '@/lib/admin/units';
import { useErrorMessage } from '@/lib/use-error-message';

const PAGE_SIZE = 25;

type Filters = Pick<
  Partial<ListUsersQuery>,
  'search' | 'status' | 'globalRole' | 'propertyId' | 'departmentId' | 'missingEid'
>;

/**
 * Users screen (plan.md section 11): filterable, paginated list. The API returns only
 * users in the caller's scope and applies the filters in the same query; the property
 * and department pickers offer only units the caller can see. The department filter is
 * a catalog department (at any property, or at the chosen one).
 *
 * Accounts from before EIDs were introduced are flagged and can be listed on their own,
 * so administrators can complete them (plan.md Phase 6a).
 */
export function UsersList() {
  const t = useTranslations('admin.users');
  const roles = useTranslations('portal.roles');
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const tree = useOrgTree();
  const units = useMemo(() => indexTree(tree.data), [tree.data]);
  const [filters, setFilters] = useState<Filters>({});
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const users = useUsers({ ...filters, page, pageSize: PAGE_SIZE });
  const ids = {
    search: useId(),
    status: useId(),
    role: useId(),
    property: useId(),
    department: useId(),
  };

  const update = (next: Filters): void => {
    setFilters({ ...filters, ...next });
    setPage(1);
  };
  const departments = catalogDepartments(units, filters.propertyId);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          <Button asChild>
            <Link href="/admin/users/new">
              <Plus /> {t('add')}
            </Link>
          </Button>
        }
      />
      <form
        role="search"
        aria-label={t('filters.label')}
        className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-6"
        onSubmit={(event) => {
          event.preventDefault();
          update({ search: search.trim() || undefined });
        }}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.search}>{t('filters.search')}</Label>
          <div className="flex gap-1">
            <Input
              id={ids.search}
              type="search"
              placeholder={t('filters.searchPlaceholder')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <Button type="submit" variant="outline" size="icon" aria-label={t('filters.search')}>
              <Search />
            </Button>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.status}>{t('filters.status')}</Label>
          <NativeSelect
            id={ids.status}
            value={filters.status ?? ''}
            onChange={(event) =>
              update({ status: (event.target.value || undefined) as Filters['status'] })
            }
          >
            <AnyOption />
            {userStatusSchema.options.map((status) => (
              <option key={status} value={status}>
                {t(`statuses.${status}`)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.role}>{t('filters.role')}</Label>
          <NativeSelect
            id={ids.role}
            value={filters.globalRole ?? ''}
            onChange={(event) =>
              update({ globalRole: (event.target.value || undefined) as Filters['globalRole'] })
            }
          >
            <AnyOption />
            {globalRoleSchema.options.map((role) => (
              <option key={role} value={role}>
                {roles(role)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.property}>{t('filters.property')}</Label>
          <NativeSelect
            id={ids.property}
            value={filters.propertyId ?? ''}
            onChange={(event) =>
              update({ propertyId: event.target.value || undefined, departmentId: undefined })
            }
          >
            <AnyOption />
            {units.byType.PROPERTY.map((property) => (
              <option key={property.id} value={property.id}>
                {unitLabel(property)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.department}>{t('filters.department')}</Label>
          <NativeSelect
            id={ids.department}
            value={filters.departmentId ?? ''}
            onChange={(event) => update({ departmentId: event.target.value || undefined })}
          >
            <AnyOption />
            {departments.map((department) => (
              <option key={department.departmentId} value={department.departmentId}>
                {department.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Checkbox
          className="pb-2"
          label={t('filters.missingEid')}
          checked={filters.missingEid === true}
          onChange={(event) => update({ missingEid: event.target.checked ? true : undefined })}
        />
      </form>

      {users.isPending ? (
        <PageSkeleton />
      ) : users.isError ? (
        <LoadError message={errorMessage(users.error)} onRetry={() => void users.refetch()} />
      ) : users.data.items.length === 0 ? (
        <StateMessage
          headingLevel="h2"
          action={null}
          title={t('emptyTitle')}
          description={t('emptyDescription')}
        />
      ) : (
        <>
          <Table aria-busy={users.isFetching}>
            <thead>
              <tr>
                <Th>{t('columns.name')}</Th>
                <Th>{t('columns.eid')}</Th>
                <Th>{t('columns.email')}</Th>
                <Th>{t('columns.role')}</Th>
                <Th>{t('columns.status')}</Th>
                <Th>{t('columns.lastLogin')}</Th>
              </tr>
            </thead>
            <tbody>
              {users.data.items.map((user) => (
                <tr key={user.id}>
                  <Td>
                    <Link href={`/admin/users/${user.id}`} className="font-medium hover:underline">
                      {t('nameFormat', { firstName: user.firstName, lastName: user.lastName })}
                    </Link>
                  </Td>
                  <Td>{user.eid ?? <Badge tone="warning">{t('eidMissing')}</Badge>}</Td>
                  <Td>{user.email}</Td>
                  <Td>{roles(user.globalRole)}</Td>
                  <Td>
                    <UserStatusBadge status={user.status} />
                  </Td>
                  <Td>
                    {user.lastLoginAt
                      ? format.dateTime(new Date(user.lastLoginAt), {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })
                      : t('never')}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination
            page={users.data.page}
            pageSize={users.data.pageSize}
            total={users.data.total}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}

function AnyOption() {
  const t = useTranslations('admin.common');
  return <option value="">{t('any')}</option>;
}
