'use client';

import { type MembershipInput, type User } from '@portal/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ListPlus, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useMemo, useState } from 'react';
import { LoadError, PageSkeleton } from '@/components/portal/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { Input, NativeSelect } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, Td, Th } from '@/components/ui/table';
import { adminKeys, useMemberships, useOrgTree } from '@/lib/admin/queries';
import { indexTree, type UnitInfo, unitLabel } from '@/lib/admin/units';
import { api, unwrap } from '@/lib/api/client';
import { useErrorMessage } from '@/lib/use-error-message';

/** A membership being edited. */
interface Row {
  /** The department at a property (`property_departments.id`). */
  propertyDepartmentId: string;
  isPrimary: boolean;
  position: string;
}

/**
 * The user's departments (plan.md section 6.2). The API returns and replaces only the
 * memberships the caller can see (Admins: in their properties), so editing here never
 * touches memberships elsewhere. Changes are collected and saved together.
 *
 * Adding (plan.md Phase 6a): the list of departments to add can be narrowed by name and
 * property, and all departments of one property or HUB can be added with one click. Both
 * offer only departments from the caller's part of the tree (the API filters it), so a
 * HUB Admin adds the HUB's departments within their scope only.
 */
export function UserMemberships({ user, editable }: { user: User; editable: boolean }) {
  const t = useTranslations('admin');
  const errorMessage = useErrorMessage();
  const memberships = useMemberships(user.id);
  const tree = useOrgTree();

  return (
    <Card className="flex flex-col gap-4">
      <div>
        <CardTitle>{t('users.memberships.title')}</CardTitle>
        <CardDescription>{t('users.memberships.description')}</CardDescription>
      </div>
      {memberships.isPending || tree.isPending ? (
        <PageSkeleton />
      ) : memberships.isError ? (
        <LoadError
          message={errorMessage(memberships.error)}
          onRetry={() => void memberships.refetch()}
        />
      ) : (
        // Seeded once per user; a refetch after saving must not reset the draft or its status.
        <MembershipsEditor
          key={user.id}
          user={user}
          editable={editable}
          initial={memberships.data.items.map((m) => ({
            propertyDepartmentId: m.propertyDepartmentId,
            isPrimary: m.isPrimary,
            position: m.position ?? '',
          }))}
        />
      )}
    </Card>
  );
}

/** Draft of the visible memberships, saved together. */
function MembershipsEditor({
  user,
  editable,
  initial,
}: {
  user: User;
  editable: boolean;
  initial: Row[];
}) {
  const t = useTranslations('admin');
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const tree = useOrgTree();
  const units = useMemo(() => indexTree(tree.data), [tree.data]);
  const [rows, setRows] = useState<Row[]>(initial);
  const [toAdd, setToAdd] = useState('');
  const [nameFilter, setNameFilter] = useState('');
  const [propertyFilter, setPropertyFilter] = useState('');
  const [bulkUnit, setBulkUnit] = useState('');
  const ids = { add: useId(), name: useId(), property: useId(), bulk: useId() };

  const save = useMutation({
    mutationFn: () => {
      const body: { memberships: MembershipInput[] } = {
        memberships: rows.map((row) => ({
          propertyDepartmentId: row.propertyDepartmentId,
          isPrimary: row.isPrimary,
          position: row.position.trim() === '' ? null : row.position.trim(),
        })),
      };
      return unwrap(
        api.PUT('/api/v1/users/{id}/memberships', { params: { path: { id: user.id } }, body }),
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.all });
    },
  });

  const usable = (d: UnitInfo): boolean =>
    d.organizationId === user.organizationId &&
    d.status === 'ACTIVE' &&
    units.byId.get(d.propertyId ?? '')?.status === 'ACTIVE' &&
    !rows.some((row) => row.propertyDepartmentId === d.id);
  const needle = nameFilter.trim().toLocaleLowerCase();
  const available = units.byType.DEPARTMENT.filter(
    (d) =>
      usable(d) &&
      (!propertyFilter || d.propertyId === propertyFilter) &&
      (!needle ||
        d.name.toLocaleLowerCase().includes(needle) ||
        d.code.toLocaleLowerCase().includes(needle)),
  );
  const properties = units.byType.PROPERTY.filter((p) => p.organizationId === user.organizationId);
  const hubs = units.byType.HUB.filter((h) => h.organizationId === user.organizationId);
  /** Departments of a property or of all properties of a HUB that can still be added. */
  const departmentsOf = (unitId: string): UnitInfo[] => {
    const unit = units.byId.get(unitId);
    const propertyIds = new Set(unit?.type === 'HUB' ? (unit.propertyIds ?? []) : [unitId]);
    return units.byType.DEPARTMENT.filter((d) => usable(d) && propertyIds.has(d.propertyId ?? ''));
  };
  const bulkCount = bulkUnit ? departmentsOf(bulkUnit).length : 0;
  const addRows = (propertyDepartmentIds: string[]): void => {
    setRows([
      ...rows,
      ...propertyDepartmentIds.map((propertyDepartmentId, index) => ({
        propertyDepartmentId,
        isPrimary: rows.length === 0 && index === 0,
        position: '',
      })),
    ]);
    save.reset();
  };
  const update = (index: number, change: Partial<Row>): void => {
    setRows(
      rows.map((row, i) => {
        if (i === index) return { ...row, ...change };
        // Only one primary department.
        return change.isPrimary ? { ...row, isPrimary: false } : row;
      }),
    );
    save.reset();
  };

  return (
    <>
      {save.isError ? <Alert tone="error">{errorMessage(save.error)}</Alert> : null}
      {save.isSuccess ? <Alert tone="success">{t('common.saved')}</Alert> : null}
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('users.memberships.empty')}</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>{t('users.memberships.department')}</Th>
              <Th>{t('users.memberships.primary')}</Th>
              <Th>{t('users.memberships.position')}</Th>
              {editable ? (
                <Th>
                  <span className="sr-only">{t('common.actions.remove')}</span>
                </Th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const unit = units.byId.get(row.propertyDepartmentId);
              const label = unit ? unitLabel(unit) : row.propertyDepartmentId;
              return (
                <tr key={row.propertyDepartmentId}>
                  <Td>{label}</Td>
                  <Td>
                    <input
                      type="radio"
                      name={`primary-${user.id}`}
                      className="size-4 accent-primary"
                      aria-label={t('users.memberships.primaryOf', { name: label })}
                      checked={row.isPrimary}
                      disabled={!editable}
                      onChange={() => update(index, { isPrimary: true })}
                    />
                  </Td>
                  <Td>
                    <Input
                      aria-label={t('users.memberships.positionOf', { name: label })}
                      value={row.position}
                      disabled={!editable}
                      maxLength={200}
                      onChange={(event) => update(index, { position: event.target.value })}
                    />
                  </Td>
                  {editable ? (
                    <Td>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label={t('common.actions.removeNamed', { name: label })}
                        onClick={() => {
                          setRows(rows.filter((_, i) => i !== index));
                          save.reset();
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </Td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      {editable ? (
        <div className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-3 rounded-md border border-border p-3">
            <legend className="px-1 text-sm font-medium">{t('users.memberships.addLabel')}</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={ids.name}>{t('users.memberships.filterName')}</Label>
                <Input
                  id={ids.name}
                  type="search"
                  value={nameFilter}
                  onChange={(event) => {
                    setNameFilter(event.target.value);
                    setToAdd('');
                  }}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={ids.property}>{t('users.memberships.filterProperty')}</Label>
                <NativeSelect
                  id={ids.property}
                  value={propertyFilter}
                  onChange={(event) => {
                    setPropertyFilter(event.target.value);
                    setToAdd('');
                  }}
                >
                  <option value="">{t('common.any')}</option>
                  {properties.map((property) => (
                    <option key={property.id} value={property.id}>
                      {unitLabel(property)}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex min-w-64 flex-1 flex-col gap-1.5">
                <Label htmlFor={ids.add}>{t('users.memberships.department')}</Label>
                <NativeSelect id={ids.add} value={toAdd} onChange={(e) => setToAdd(e.target.value)}>
                  <option value="">
                    {t('users.memberships.matching', { count: available.length })}
                  </option>
                  {available.map((department) => (
                    <option key={department.id} value={department.id}>
                      {unitLabel(department)}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <Button
                variant="outline"
                disabled={!toAdd}
                onClick={() => {
                  addRows([toAdd]);
                  setToAdd('');
                }}
              >
                <Plus /> {t('users.memberships.add')}
              </Button>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex min-w-64 flex-1 flex-col gap-1.5">
                <Label htmlFor={ids.bulk}>{t('users.memberships.addAllLabel')}</Label>
                <NativeSelect
                  id={ids.bulk}
                  value={bulkUnit}
                  onChange={(event) => setBulkUnit(event.target.value)}
                >
                  <option value="">{t('users.memberships.addAllNone')}</option>
                  {properties.length > 0 ? (
                    <optgroup label={t('users.memberships.properties')}>
                      {properties.map((property) => (
                        <option key={property.id} value={property.id}>
                          {unitLabel(property)}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  {hubs.length > 0 ? (
                    <optgroup label={t('users.memberships.hubs')}>
                      {hubs.map((hub) => (
                        <option key={hub.id} value={hub.id}>
                          {hub.name}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </NativeSelect>
              </div>
              <Button
                variant="outline"
                disabled={bulkCount === 0}
                onClick={() => {
                  addRows(departmentsOf(bulkUnit).map((d) => d.id));
                  setBulkUnit('');
                }}
              >
                <ListPlus /> {t('users.memberships.addAll', { count: bulkCount })}
              </Button>
            </div>
          </fieldset>
          <div className="flex justify-end">
            <Button disabled={save.isPending} onClick={() => save.mutate()}>
              {t('common.actions.save')}
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}
