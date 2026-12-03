'use client';

import { type SubsystemInfo, type SubsystemStatus } from '@portal/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/admin/confirm-dialog';
import { PageHeader } from '@/components/admin/page-header';
import { LoadError, PageSkeleton, StateMessage } from '@/components/portal/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription } from '@/components/ui/card';
import { Table, Td, Th } from '@/components/ui/table';
import { useCatalogText } from '@/lib/admin/catalog-text';
import { useAdminPermissions } from '@/lib/admin/permissions';
import { adminKeys, useSubsystemCatalog, useSubsystems } from '@/lib/admin/queries';
import { api, unwrap } from '@/lib/api/client';
import { sessionKeys } from '@/lib/session';
import { useErrorMessage } from '@/lib/use-error-message';

/**
 * Modules screen (plan.md section 11): registered subsystems with their status and a
 * read-only preview of their roles and permissions (they come from the manifests).
 * Super Admins switch a subsystem on or off; turning it off keeps its grants.
 */
export function SubsystemsView() {
  const t = useTranslations('admin');
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const permissions = useAdminPermissions();
  const text = useCatalogText();
  const subsystems = useSubsystems();
  const [toDisable, setToDisable] = useState<SubsystemInfo | null>(null);
  const setStatus = useMutation({
    mutationFn: ({ key, status }: { key: string; status: SubsystemStatus }) =>
      unwrap(
        api.PATCH('/api/v1/subsystems/{key}', { params: { path: { key } }, body: { status } }),
      ),
    onSuccess: async () => {
      setToDisable(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.subsystems }),
        queryClient.invalidateQueries({ queryKey: sessionKeys.access }),
      ]);
    },
  });

  if (subsystems.isPending) return <PageSkeleton />;
  if (subsystems.isError) {
    return (
      <LoadError
        message={errorMessage(subsystems.error)}
        onRetry={() => void subsystems.refetch()}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('subsystems.title')} description={t('subsystems.description')} />
      {setStatus.isError && !toDisable ? (
        <Alert tone="error">{errorMessage(setStatus.error)}</Alert>
      ) : null}
      {subsystems.data.items.length === 0 ? (
        <StateMessage
          headingLevel="h2"
          action={null}
          title={t('subsystems.title')}
          description={t('subsystems.empty')}
        />
      ) : (
        subsystems.data.items.map((subsystem) => (
          <SubsystemCard
            key={subsystem.key}
            subsystem={subsystem}
            name={text(subsystem.nameKey, subsystem.key)}
            description={text(subsystem.descriptionKey, '')}
            canToggle={permissions.isSuperAdmin}
            pending={setStatus.isPending}
            onEnable={() => setStatus.mutate({ key: subsystem.key, status: 'ACTIVE' })}
            onDisable={() => {
              setStatus.reset();
              setToDisable(subsystem);
            }}
          />
        ))
      )}
      <ConfirmDialog
        open={toDisable !== null}
        onOpenChange={(open) => (!open ? setToDisable(null) : undefined)}
        title={t('subsystems.disableTitle', {
          name: toDisable ? text(toDisable.nameKey, toDisable.key) : '',
        })}
        description={t('subsystems.disableDescription')}
        confirmLabel={t('subsystems.disable')}
        pending={setStatus.isPending}
        error={setStatus.isError ? errorMessage(setStatus.error) : null}
        onConfirm={() =>
          toDisable ? setStatus.mutate({ key: toDisable.key, status: 'DISABLED' }) : undefined
        }
      />
    </div>
  );
}

/** Props of {@link SubsystemCard}. */
interface SubsystemCardProps {
  subsystem: SubsystemInfo;
  name: string;
  description: string;
  canToggle: boolean;
  pending: boolean;
  onEnable: () => void;
  onDisable: () => void;
}

function SubsystemCard({
  subsystem,
  name,
  description,
  canToggle,
  pending,
  onEnable,
  onDisable,
}: SubsystemCardProps) {
  const t = useTranslations('admin');
  const scopeTypes = useTranslations('common.scopeTypes');
  const format = useFormatter();
  const [open, setOpen] = useState(false);
  const panelId = `subsystem-${subsystem.key}`;
  const active = subsystem.status === 'ACTIVE';

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold tracking-tight">{name}</h2>
        <Badge tone={active ? 'success' : 'muted'}>
          {t(`subsystems.statuses.${subsystem.status}`)}
        </Badge>
        <code className="text-xs text-muted-foreground">
          {t('subsystems.keyValue', { key: subsystem.key })}
        </code>
        {canToggle ? (
          <Button
            variant="outline"
            size="sm"
            className="ms-auto"
            disabled={pending}
            onClick={active ? onDisable : onEnable}
          >
            {active ? t('subsystems.disable') : t('subsystems.enable')}
          </Button>
        ) : null}
      </div>
      {description ? <CardDescription>{description}</CardDescription> : null}
      <p className="text-sm text-muted-foreground">
        {t('subsystems.scopesValue', {
          scopes: format.list(subsystem.supportedScopes.map((scope) => scopeTypes(scope))),
        })}
      </p>
      <div>
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen(!open)}
        >
          <ChevronRight className={open ? 'rotate-90' : 'rtl:rotate-180'} />
          {t('subsystems.catalogToggle')}
        </Button>
      </div>
      <div id={panelId} hidden={!open}>
        {open ? <SubsystemCatalog subsystemKey={subsystem.key} /> : null}
      </div>
    </Card>
  );
}

/** Roles with their permissions, and the permission catalog. */
function SubsystemCatalog({ subsystemKey }: { subsystemKey: string }) {
  const t = useTranslations('admin.subsystems');
  const text = useCatalogText();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const catalog = useSubsystemCatalog(subsystemKey);
  if (catalog.isPending) return <PageSkeleton />;
  if (catalog.isError) {
    return (
      <LoadError message={errorMessage(catalog.error)} onRetry={() => void catalog.refetch()} />
    );
  }
  const permissionName = (code: string): string =>
    text(catalog.data.permissions.find((p) => p.code === code)?.nameKey, code);
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Table>
        <thead>
          <tr>
            <Th>{t('roles')}</Th>
            <Th>{t('permissions')}</Th>
          </tr>
        </thead>
        <tbody>
          {catalog.data.roles.map((role) => (
            <tr key={role.code}>
              <Td className="font-medium">{text(role.nameKey, role.code)}</Td>
              <Td>{format.list(role.permissions.map(permissionName))}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
      <Table>
        <thead>
          <tr>
            <Th>{t('permissions')}</Th>
            <Th>{t('key')}</Th>
          </tr>
        </thead>
        <tbody>
          {catalog.data.permissions.map((permission) => (
            <tr key={permission.code}>
              <Td>
                {text(permission.nameKey, permission.code)}
                {permission.descriptionKey ? (
                  <p className="text-xs text-muted-foreground">
                    {text(permission.descriptionKey, '')}
                  </p>
                ) : null}
              </Td>
              <Td>
                <code className="text-xs">{permission.code}</code>
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
