'use client';

import { type Department, type Paginated, type PropertyDepartmentList } from '@portal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { LoadError, PageSkeleton } from '@/components/portal/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { adminKeys } from '@/lib/admin/queries';
import { api, unwrap } from '@/lib/api/client';
import { sessionKeys } from '@/lib/session';
import { useErrorMessage } from '@/lib/use-error-message';

/** The property whose departments are edited; `null` = closed. */
export type PropertyDepartmentsTarget = {
  id: string;
  name: string;
  organizationId: string;
} | null;

/**
 * Chooses which catalog departments a property has (plan.md Phase 6a), for Super Admins
 * and the Admins of the property. Inactive catalog departments can stay where they are
 * but cannot be added; a department with members cannot be removed (the API answers
 * `ORG_UNIT_HAS_CHILDREN`, and the checkbox says why up front).
 */
export function PropertyDepartmentsDialog({
  target,
  onClose,
}: {
  target: PropertyDepartmentsTarget;
  onClose: () => void;
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      {target ? (
        <DialogContent>
          <PropertyDepartmentsLoader key={target.id} target={target} onDone={onClose} />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function PropertyDepartmentsLoader({
  target,
  onDone,
}: {
  target: NonNullable<PropertyDepartmentsTarget>;
  onDone: () => void;
}) {
  const t = useTranslations('admin.departments.assign');
  const errorMessage = useErrorMessage();
  const data = useQuery({
    queryKey: adminKeys.propertyDepartments(target.id),
    queryFn: async () => {
      const [catalog, assigned] = await Promise.all([
        unwrap(
          api.GET('/api/v1/departments', {
            params: { query: { organizationId: target.organizationId, pageSize: 100 } },
          }),
        ) as Promise<Paginated<Department>>,
        unwrap(
          api.GET('/api/v1/properties/{id}/departments', {
            params: { path: { id: target.id } },
          }),
        ) as Promise<PropertyDepartmentList>,
      ]);
      return { catalog: catalog.items, assigned: assigned.items };
    },
  });
  const title = t('title', { name: target.name });

  if (data.isPending || data.isError) {
    return (
      <>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="sr-only">{title}</DialogDescription>
        {data.isPending ? (
          <PageSkeleton />
        ) : (
          <LoadError message={errorMessage(data.error)} onRetry={() => void data.refetch()} />
        )}
      </>
    );
  }
  return (
    <PropertyDepartmentsForm
      target={target}
      title={title}
      catalog={data.data.catalog}
      assigned={data.data.assigned}
      onDone={onDone}
    />
  );
}

function PropertyDepartmentsForm({
  target,
  title,
  catalog,
  assigned,
  onDone,
}: {
  target: NonNullable<PropertyDepartmentsTarget>;
  title: string;
  catalog: Department[];
  assigned: PropertyDepartmentList['items'];
  onDone: () => void;
}) {
  const t = useTranslations('admin');
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const filterId = useId();
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState(() => new Set(assigned.map((a) => a.departmentId)));
  const members = new Map(assigned.map((a) => [a.departmentId, a.memberCount]));
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.PUT('/api/v1/properties/{id}/departments', {
          params: { path: { id: target.id } },
          body: { departmentIds: [...selected] },
        }),
      ),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.all }),
        queryClient.invalidateQueries({ queryKey: sessionKeys.access }),
      ]);
      onDone();
    },
  });
  const needle = filter.trim().toLocaleLowerCase();
  const shown = catalog.filter(
    (d) =>
      !needle ||
      d.name.toLocaleLowerCase().includes(needle) ||
      d.code.toLocaleLowerCase().includes(needle),
  );

  return (
    <form
      method="post"
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>{t('departments.assign.description')}</DialogDescription>
      {save.isError ? <Alert tone="error">{errorMessage(save.error)}</Alert> : null}
      {catalog.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('departments.assign.emptyCatalog')}</p>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={filterId}>{t('departments.assign.filter')}</Label>
            <Input
              id={filterId}
              type="search"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
          </div>
          <fieldset className="flex max-h-80 flex-col gap-2 overflow-y-auto">
            <legend className="sr-only">{t('departments.title')}</legend>
            {shown.map((department) => {
              const memberCount = members.get(department.id) ?? 0;
              const isAssigned = members.has(department.id);
              // Kept but locked: members must be moved first; inactive ones cannot be added.
              const locked = isAssigned && memberCount > 0;
              const unavailable = !isAssigned && department.status !== 'ACTIVE';
              return (
                <Checkbox
                  key={department.id}
                  label={
                    <span className="flex flex-wrap items-center gap-2">
                      <span>
                        {department.name} ({department.code})
                      </span>
                      {isAssigned ? (
                        <span className="text-xs text-muted-foreground">
                          {t('departments.assign.members', { count: memberCount })}
                        </span>
                      ) : null}
                      {unavailable ? (
                        <span className="text-xs text-muted-foreground">
                          {t('common.status.INACTIVE')}
                        </span>
                      ) : null}
                    </span>
                  }
                  checked={selected.has(department.id)}
                  disabled={(locked && selected.has(department.id)) || unavailable}
                  onChange={(event) => {
                    const next = new Set(selected);
                    if (event.target.checked) next.add(department.id);
                    else next.delete(department.id);
                    setSelected(next);
                    save.reset();
                  }}
                />
              );
            })}
          </fieldset>
        </>
      )}
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            {t('common.actions.cancel')}
          </Button>
        </DialogClose>
        <Button type="submit" disabled={save.isPending || catalog.length === 0}>
          {t('common.actions.save')}
        </Button>
      </DialogFooter>
    </form>
  );
}
