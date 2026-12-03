'use client';

import { type AdminScopeEntry, type User } from '@portal/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { LoadError, PageSkeleton } from '@/components/portal/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { adminKeys, useAdminScopes, useOrgTree } from '@/lib/admin/queries';
import { indexTree, type UnitInfo, unitLabel } from '@/lib/admin/units';
import { api, unwrap } from '@/lib/api/client';
import { sessionKeys } from '@/lib/session';
import { useErrorMessage } from '@/lib/use-error-message';

/** `TYPE:id` key of a scope entry. */
const keyOf = (entry: AdminScopeEntry): string => `${entry.scopeType}:${entry.scopeId}`;

/**
 * An Admin's management scope (plan.md section 3; Super Admins only): properties and
 * HUBs of the Admin's organization. A HUB stands for all its properties, now and later.
 */
export function UserAdminScopes({ user }: { user: User }) {
  const t = useTranslations('admin');
  const errorMessage = useErrorMessage();
  const scopes = useAdminScopes(user.id, true);
  const tree = useOrgTree();

  return (
    <Card className="flex flex-col gap-4">
      <div>
        <CardTitle>{t('users.scopes.title')}</CardTitle>
        <CardDescription>{t('users.scopes.description')}</CardDescription>
      </div>
      {scopes.isPending || tree.isPending ? (
        <PageSkeleton />
      ) : scopes.isError ? (
        <LoadError message={errorMessage(scopes.error)} onRetry={() => void scopes.refetch()} />
      ) : (
        <ScopesForm key={user.id} user={user} initial={scopes.data.items.map(keyOf)} />
      )}
    </Card>
  );
}

/** Checkbox lists of properties and HUBs, saved together. */
function ScopesForm({ user, initial }: { user: User; initial: string[] }) {
  const t = useTranslations('admin');
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const tree = useOrgTree();
  const units = useMemo(() => indexTree(tree.data), [tree.data]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(initial));

  const save = useMutation({
    mutationFn: () => {
      const entries = [...selected].map((key): AdminScopeEntry => {
        const [scopeType, scopeId] = key.split(':') as [AdminScopeEntry['scopeType'], string];
        return { scopeType, scopeId };
      });
      return unwrap(
        api.PUT('/api/v1/users/{id}/admin-scopes', {
          params: { path: { id: user.id } },
          body: { scopes: entries },
        }),
      );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.all }),
        queryClient.invalidateQueries({ queryKey: sessionKeys.access }),
      ]);
    },
  });

  const toggle = (key: string, checked: boolean): void => {
    const next = new Set(selected);
    if (checked) next.add(key);
    else next.delete(key);
    setSelected(next);
    save.reset();
  };
  const ofOrganization = (list: UnitInfo[]): UnitInfo[] =>
    list.filter((unit) => unit.organizationId === user.organizationId);

  return (
    <form
      method="post"
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      {save.isError ? <Alert tone="error">{errorMessage(save.error)}</Alert> : null}
      {save.isSuccess ? <Alert tone="success">{t('common.saved')}</Alert> : null}
      <div className="grid gap-6 sm:grid-cols-2">
        {(['PROPERTY', 'HUB'] as const).map((type) => (
          <fieldset key={type} className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">
              {type === 'PROPERTY' ? t('users.scopes.properties') : t('users.scopes.hubs')}
            </legend>
            {ofOrganization(units.byType[type]).length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('common.empty')}</p>
            ) : (
              ofOrganization(units.byType[type]).map((unit) => {
                const key = `${type}:${unit.id}`;
                return (
                  <Checkbox
                    key={key}
                    label={unitLabel(unit)}
                    checked={selected.has(key)}
                    onChange={(event) => toggle(key, event.target.checked)}
                  />
                );
              })
            )}
          </fieldset>
        ))}
      </div>
      <div>
        <Button type="submit" disabled={save.isPending}>
          {t('common.actions.save')}
        </Button>
      </div>
    </form>
  );
}
