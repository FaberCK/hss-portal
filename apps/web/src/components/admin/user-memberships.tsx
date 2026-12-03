'use client';

import { type MembershipInput, type User } from '@portal/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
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
import { indexTree, unitLabel } from '@/lib/admin/units';
import { api, unwrap } from '@/lib/api/client';
import { useErrorMessage } from '@/lib/use-error-message';

/** A membership being edited. */
interface Row {
  departmentId: string;
  isPrimary: boolean;
  position: string;
}

/**
 * The user's departments (plan.md section 6.2). The API returns and replaces only the
 * memberships the caller can see (Admins: in their properties), so editing here never
 * touches memberships elsewhere. Changes are collected and saved together.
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
            departmentId: m.departmentId,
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
  const addId = useId();

  const save = useMutation({
    mutationFn: () => {
      const body: { memberships: MembershipInput[] } = {
        memberships: rows.map((row) => ({
          departmentId: row.departmentId,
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

  const available = units.byType.DEPARTMENT.filter(
    (d) =>
      d.organizationId === user.organizationId &&
      d.status === 'ACTIVE' &&
      !rows.some((row) => row.departmentId === d.id),
  );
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
              {editable ? <Th className="sr-only">{t('common.actions.remove')}</Th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const unit = units.byId.get(row.departmentId);
              const label = unit ? unitLabel(unit) : row.departmentId;
              return (
                <tr key={row.departmentId}>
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
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex min-w-64 flex-1 flex-col gap-1.5">
            <Label htmlFor={addId}>{t('users.memberships.addLabel')}</Label>
            <NativeSelect id={addId} value={toAdd} onChange={(e) => setToAdd(e.target.value)}>
              <option value="">{t('users.form.noDepartment')}</option>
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
              setRows([
                ...rows,
                { departmentId: toAdd, isPrimary: rows.length === 0, position: '' },
              ]);
              setToAdd('');
              save.reset();
            }}
          >
            <Plus /> {t('users.memberships.add')}
          </Button>
          <Button className="ms-auto" disabled={save.isPending} onClick={() => save.mutate()}>
            {t('common.actions.save')}
          </Button>
        </div>
      ) : null}
    </>
  );
}
