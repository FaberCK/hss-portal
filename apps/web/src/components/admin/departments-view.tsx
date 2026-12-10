'use client';

import { type Department, type Paginated } from '@portal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useMemo, useState } from 'react';
import { ConfirmDialog } from '@/components/admin/confirm-dialog';
import { PageHeader } from '@/components/admin/page-header';
import { UnitStatusBadge } from '@/components/admin/status-badge';
import { UnitDialog, type UnitDialogTarget } from '@/components/admin/unit-dialog';
import { LoadError, PageSkeleton, StateMessage } from '@/components/portal/states';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, Td, Th } from '@/components/ui/table';
import { useAdminPermissions } from '@/lib/admin/permissions';
import { adminKeys, useOrgTree } from '@/lib/admin/queries';
import { deleteUnit } from '@/lib/admin/unit-api';
import { indexTree, unitLabel } from '@/lib/admin/units';
import { api, unwrap } from '@/lib/api/client';
import { sessionKeys } from '@/lib/session';
import { useErrorMessage } from '@/lib/use-error-message';

/**
 * Department catalog screen (plan.md Phase 6a): one list of departments for the whole
 * organization. Super Admins add, edit and delete departments here; Admins see the
 * catalog and assign departments to their properties on the structure screen. The
 * "properties" column lists only properties the caller can see (the API limits it).
 */
export function DepartmentsView() {
  const t = useTranslations('admin');
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const permissions = useAdminPermissions();
  const tree = useOrgTree();
  const units = useMemo(() => indexTree(tree.data), [tree.data]);
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const searchId = useId();
  const departments = useQuery({
    queryKey: adminKeys.departments(applied),
    queryFn: (): Promise<Paginated<Department>> =>
      unwrap(
        api.GET('/api/v1/departments', {
          params: { query: { pageSize: 100, ...(applied ? { search: applied } : {}) } },
        }),
      ),
    placeholderData: (previous) => previous,
  });
  const [dialog, setDialog] = useState<UnitDialogTarget>(null);
  const [toDelete, setToDelete] = useState<Department | null>(null);
  const remove = useMutation({
    mutationFn: (department: Department) => deleteUnit('DEPARTMENT', department.id),
    onSuccess: async () => {
      setToDelete(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.all }),
        queryClient.invalidateQueries({ queryKey: sessionKeys.access }),
      ]);
    },
  });

  if (departments.isPending || tree.isPending) return <PageSkeleton />;
  if (departments.isError) {
    return (
      <LoadError
        message={errorMessage(departments.error)}
        onRetry={() => void departments.refetch()}
      />
    );
  }
  const organization = tree.data?.organizations[0];
  const manage = permissions.manageStructure;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('departments.title')}
        description={manage ? t('departments.description') : t('departments.descriptionAdmin')}
        actions={
          manage && organization ? (
            <Button
              onClick={() =>
                setDialog({
                  mode: 'create',
                  type: 'DEPARTMENT',
                  parentId: organization.id,
                  parentName: organization.name,
                })
              }
            >
              <Plus /> {t('units.add.DEPARTMENT')}
            </Button>
          ) : null
        }
      />
      <form
        role="search"
        aria-label={t('departments.search')}
        className="flex max-w-md flex-col gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          setApplied(search.trim());
        }}
      >
        <Label htmlFor={searchId}>{t('departments.search')}</Label>
        <div className="flex gap-1">
          <Input
            id={searchId}
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <Button type="submit" variant="outline" size="icon" aria-label={t('departments.search')}>
            <Search />
          </Button>
        </div>
      </form>
      {departments.data.items.length === 0 ? (
        <StateMessage
          headingLevel="h2"
          action={null}
          title={t('departments.title')}
          description={t('common.empty')}
        />
      ) : (
        <Table aria-busy={departments.isFetching}>
          <thead>
            <tr>
              <Th>{t('units.fields.name')}</Th>
              <Th>{t('units.fields.code')}</Th>
              <Th>{t('departments.properties')}</Th>
              {manage ? (
                <Th>
                  <span className="sr-only">{t('common.actions.edit')}</span>
                </Th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {departments.data.items.map((department) => (
              <tr key={department.id}>
                <Td>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{department.name}</span>
                    <UnitStatusBadge status={department.status} />
                  </div>
                </Td>
                <Td>{department.code}</Td>
                <Td>
                  {department.propertyIds.length === 0 ? (
                    <span className="text-muted-foreground">
                      {t('departments.propertyCount', { count: 0 })}
                    </span>
                  ) : (
                    <ul className="flex flex-col gap-0.5">
                      {department.propertyIds.map((id) => {
                        const unit = units.byId.get(id);
                        return <li key={id}>{unit ? unitLabel(unit) : id}</li>;
                      })}
                    </ul>
                  )}
                </Td>
                {manage ? (
                  <Td>
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label={t('common.actions.editNamed', { name: department.name })}
                        onClick={() =>
                          setDialog({
                            mode: 'edit',
                            type: 'DEPARTMENT',
                            id: department.id,
                            name: department.name,
                          })
                        }
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label={t('common.actions.deleteNamed', { name: department.name })}
                        onClick={() => {
                          remove.reset();
                          setToDelete(department);
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </Td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <UnitDialog target={dialog} onClose={() => setDialog(null)} />
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => (!open ? setToDelete(null) : undefined)}
        title={t('common.confirmDelete.title', { name: toDelete?.name ?? '' })}
        description={t('departments.deleteDescription')}
        confirmLabel={t('common.actions.delete')}
        pending={remove.isPending}
        error={remove.isError ? errorMessage(remove.error) : null}
        onConfirm={() => (toDelete ? remove.mutate(toDelete) : undefined)}
      />
    </div>
  );
}
