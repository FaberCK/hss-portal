'use client';

import {
  type Grant,
  type GrantInput,
  type GrantScopeType,
  type SubsystemRoleList,
  type User,
} from '@portal/shared';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useId, useMemo, useState } from 'react';
import { LoadError, PageSkeleton } from '@/components/portal/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { Input, NativeSelect } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, Td, Th } from '@/components/ui/table';
import { useCatalogText } from '@/lib/admin/catalog-text';
import { useAdminPermissions } from '@/lib/admin/permissions';
import { adminKeys, useGrants, useOrgTree, useSubsystems } from '@/lib/admin/queries';
import { indexTree, unitLabel } from '@/lib/admin/units';
import { api, unwrap } from '@/lib/api/client';
import { useErrorMessage } from '@/lib/use-error-message';

/** Request form of an existing grant (unchanged expiry is accepted even if past). */
const toInput = (grant: Grant): GrantInput => ({
  subsystemKey: grant.subsystemKey,
  roleCode: grant.roleCode,
  scopeType: grant.scopeType,
  scopeId: grant.scopeId,
  expiresAt: grant.expiresAt,
});
const sameGrant = (a: GrantInput, b: GrantInput): boolean =>
  a.subsystemKey === b.subsystemKey &&
  a.roleCode === b.roleCode &&
  a.scopeType === b.scopeType &&
  a.scopeId === b.scopeId;

/**
 * Subsystem access matrix of a user (plan.md section 11: subsystem × role × scope). Each
 * row is one grant; adding or removing one saves the whole visible set (`PUT`), and the
 * API keeps grants outside the caller's scope untouched. Levels and units offered are
 * those the caller may grant on and the subsystem supports.
 */
export function UserGrants({ user, editable }: { user: User; editable: boolean }) {
  const t = useTranslations('admin');
  const scopeTypes = useTranslations('common.scopeTypes');
  const format = useFormatter();
  const text = useCatalogText();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const permissions = useAdminPermissions();
  const grants = useGrants(user.id);
  const subsystems = useSubsystems();
  const tree = useOrgTree();
  const units = useMemo(() => indexTree(tree.data), [tree.data]);
  const catalogs = useQueries({
    queries: (subsystems.data?.items ?? []).map((subsystem) => ({
      queryKey: [...adminKeys.subsystemCatalog(subsystem.key), 'roles'],
      queryFn: (): Promise<SubsystemRoleList> =>
        unwrap(
          api.GET('/api/v1/subsystems/{key}/roles', { params: { path: { key: subsystem.key } } }),
        ),
    })),
  });
  const rolesOf = (key: string) =>
    catalogs[subsystems.data?.items.findIndex((s) => s.key === key) ?? -1]?.data?.items ?? [];

  const save = useMutation({
    mutationFn: (next: GrantInput[]) =>
      unwrap(
        api.PUT('/api/v1/users/{id}/subsystem-grants', {
          params: { path: { id: user.id } },
          body: { grants: next },
        }),
      ),
    onSuccess: async (result) => {
      queryClient.setQueryData(adminKeys.grants(user.id), result);
      await queryClient.invalidateQueries({ queryKey: adminKeys.grants(user.id) });
    },
  });

  if (grants.isPending || subsystems.isPending || tree.isPending) {
    return (
      <Card>
        <PageSkeleton />
      </Card>
    );
  }
  if (grants.isError || subsystems.isError) {
    const error = grants.error ?? subsystems.error;
    return (
      <Card>
        <LoadError message={errorMessage(error)} onRetry={() => void grants.refetch()} />
      </Card>
    );
  }
  const current = grants.data.items;
  const subsystemName = (key: string): string =>
    text(subsystems.data.items.find((s) => s.key === key)?.nameKey, key);
  const roleName = (key: string, code: string): string =>
    text(rolesOf(key).find((r) => r.code === code)?.nameKey, code);

  return (
    <Card className="flex flex-col gap-4">
      <div>
        <CardTitle>{t('users.grants.title')}</CardTitle>
        <CardDescription>{t('users.grants.description')}</CardDescription>
      </div>
      {save.isError ? <Alert tone="error">{errorMessage(save.error)}</Alert> : null}
      {current.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('users.grants.empty')}</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>{t('users.grants.module')}</Th>
              <Th>{t('users.grants.role')}</Th>
              <Th>{t('users.grants.scope')}</Th>
              <Th>{t('users.grants.expires')}</Th>
              {editable ? (
                <Th>
                  <span className="sr-only">{t('common.actions.remove')}</span>
                </Th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {current.map((grant) => {
              const unit = units.byId.get(grant.scopeId);
              const label = t('users.grants.grantLabel', {
                module: subsystemName(grant.subsystemKey),
                role: roleName(grant.subsystemKey, grant.roleCode),
              });
              return (
                <tr
                  key={`${grant.subsystemKey}|${grant.roleCode}|${grant.scopeType}|${grant.scopeId}`}
                >
                  <Td>{subsystemName(grant.subsystemKey)}</Td>
                  <Td>{roleName(grant.subsystemKey, grant.roleCode)}</Td>
                  <Td>
                    <span className="text-xs text-muted-foreground">
                      {scopeTypes(grant.scopeType)}
                    </span>{' '}
                    {unit ? unitLabel(unit) : t('users.grants.unknownUnit')}
                  </Td>
                  <Td>
                    {grant.expiresAt
                      ? format.dateTime(new Date(grant.expiresAt), { dateStyle: 'medium' })
                      : t('users.grants.never')}
                  </Td>
                  {editable ? (
                    <Td>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        disabled={save.isPending}
                        aria-label={t('common.actions.removeNamed', { name: label })}
                        onClick={() =>
                          save.mutate(
                            current.map(toInput).filter((g) => !sameGrant(g, toInput(grant))),
                          )
                        }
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
        subsystems.data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('users.grants.noModules')}</p>
        ) : (
          <AddGrantForm
            subsystems={subsystems.data.items}
            rolesOf={rolesOf}
            levels={permissions.grantableLevels}
            units={units}
            organizationId={user.organizationId}
            pending={save.isPending}
            onAdd={(grant) => {
              const existing = current.map(toInput);
              if (existing.some((g) => sameGrant(g, grant))) return;
              save.mutate([...existing, grant]);
            }}
          />
        )
      ) : null}
    </Card>
  );
}

/** Props of {@link AddGrantForm}. */
interface AddGrantFormProps {
  subsystems: Array<{ key: string; nameKey: string; supportedScopes: GrantScopeType[] }>;
  rolesOf: (key: string) => Array<{ code: string; nameKey: string }>;
  levels: readonly GrantScopeType[];
  units: ReturnType<typeof indexTree>;
  organizationId: string | null;
  pending: boolean;
  onAdd: (grant: GrantInput) => void;
}

function AddGrantForm({
  subsystems,
  rolesOf,
  levels,
  units,
  organizationId,
  pending,
  onAdd,
}: AddGrantFormProps) {
  const t = useTranslations('admin.users.grants');
  const scopeTypes = useTranslations('common.scopeTypes');
  const text = useCatalogText();
  const ids = {
    module: useId(),
    role: useId(),
    level: useId(),
    unit: useId(),
    expires: useId(),
    hint: useId(),
  };
  const [moduleKey, setModuleKey] = useState(subsystems[0]?.key ?? '');
  const subsystem = subsystems.find((s) => s.key === moduleKey);
  const roles = rolesOf(moduleKey);
  const levelOptions = levels.filter((level) => subsystem?.supportedScopes.includes(level));
  const [roleCode, setRoleCode] = useState('');
  const [level, setLevel] = useState<GrantScopeType | ''>('');
  const [unitId, setUnitId] = useState('');
  const [expires, setExpires] = useState('');
  const effectiveRole = roles.some((r) => r.code === roleCode) ? roleCode : (roles[0]?.code ?? '');
  const effectiveLevel = level && levelOptions.includes(level) ? level : (levelOptions[0] ?? '');
  const unitOptions = effectiveLevel
    ? units.byType[effectiveLevel].filter(
        (unit) => !organizationId || unit.organizationId === organizationId,
      )
    : [];
  const effectiveUnit = unitOptions.some((u) => u.id === unitId) ? unitId : '';

  return (
    <form
      method="post"
      className="grid gap-3 rounded-md border border-dashed border-border p-4 sm:grid-cols-2 lg:grid-cols-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!effectiveRole || !effectiveLevel || !effectiveUnit) return;
        onAdd({
          subsystemKey: moduleKey,
          roleCode: effectiveRole,
          scopeType: effectiveLevel,
          scopeId: effectiveUnit,
          expiresAt: expires ? new Date(`${expires}T00:00:00`).toISOString() : null,
        });
        setUnitId('');
        setExpires('');
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={ids.module}>{t('module')}</Label>
        <NativeSelect
          id={ids.module}
          value={moduleKey}
          onChange={(e) => setModuleKey(e.target.value)}
        >
          {subsystems.map((s) => (
            <option key={s.key} value={s.key}>
              {text(s.nameKey, s.key)}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={ids.role}>{t('role')}</Label>
        <NativeSelect
          id={ids.role}
          value={effectiveRole}
          onChange={(e) => setRoleCode(e.target.value)}
        >
          {roles.map((role) => (
            <option key={role.code} value={role.code}>
              {text(role.nameKey, role.code)}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={ids.level}>{t('level')}</Label>
        <NativeSelect
          id={ids.level}
          value={effectiveLevel}
          onChange={(e) => setLevel(e.target.value as GrantScopeType)}
        >
          {levelOptions.map((value) => (
            <option key={value} value={value}>
              {scopeTypes(value)}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={ids.unit}>{t('unit')}</Label>
        <NativeSelect
          id={ids.unit}
          value={effectiveUnit}
          onChange={(e) => setUnitId(e.target.value)}
        >
          <option value="" disabled>
            {t('chooseUnit')}
          </option>
          {unitOptions.map((unit) => (
            <option key={unit.id} value={unit.id}>
              {unitLabel(unit)}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={ids.expires}>{t('expires')}</Label>
        <Input
          id={ids.expires}
          type="date"
          aria-describedby={ids.hint}
          value={expires}
          onChange={(e) => setExpires(e.target.value)}
        />
        <p id={ids.hint} className="text-xs text-muted-foreground">
          {t('expiresHint')}
        </p>
      </div>
      <div className="sm:col-span-2 lg:col-span-5">
        <Button type="submit" disabled={pending || !effectiveUnit || !effectiveRole}>
          <Plus /> {t('add')}
        </Button>
      </div>
    </form>
  );
}
