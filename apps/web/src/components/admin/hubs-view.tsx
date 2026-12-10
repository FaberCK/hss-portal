'use client';

import { type Hub, type Paginated } from '@portal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { ConfirmDialog } from '@/components/admin/confirm-dialog';
import { PageHeader } from '@/components/admin/page-header';
import { UnitStatusBadge } from '@/components/admin/status-badge';
import { UnitDialog, type UnitDialogTarget } from '@/components/admin/unit-dialog';
import { LoadError, PageSkeleton, StateMessage } from '@/components/portal/states';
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
import { Table, Td, Th } from '@/components/ui/table';
import { useAdminPermissions } from '@/lib/admin/permissions';
import { adminKeys, useOrgTree } from '@/lib/admin/queries';
import { deleteUnit } from '@/lib/admin/unit-api';
import { indexTree, type UnitIndex, unitLabel } from '@/lib/admin/units';
import { api, unwrap } from '@/lib/api/client';
import { sessionKeys } from '@/lib/session';
import { useErrorMessage } from '@/lib/use-error-message';

/**
 * HUBs screen (plan.md section 11): list of HUBs with their properties. Super Admins
 * create, edit and delete HUBs and choose their properties; Admins see the HUBs assigned
 * to them (the API returns only those).
 */
export function HubsView() {
  const t = useTranslations('admin');
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const permissions = useAdminPermissions();
  const tree = useOrgTree();
  const units = useMemo(() => indexTree(tree.data), [tree.data]);
  const hubs = useQuery({
    queryKey: adminKeys.hubs,
    queryFn: (): Promise<Paginated<Hub>> =>
      unwrap(api.GET('/api/v1/hubs', { params: { query: { pageSize: 100 } } })),
  });
  const [dialog, setDialog] = useState<UnitDialogTarget>(null);
  const [editing, setEditing] = useState<Hub | null>(null);
  const [toDelete, setToDelete] = useState<Hub | null>(null);
  const remove = useMutation({
    mutationFn: (hub: Hub) => deleteUnit('HUB', hub.id),
    onSuccess: async () => {
      setToDelete(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.all }),
        queryClient.invalidateQueries({ queryKey: sessionKeys.access }),
      ]);
    },
  });

  if (hubs.isPending || tree.isPending) return <PageSkeleton />;
  if (hubs.isError) {
    return <LoadError message={errorMessage(hubs.error)} onRetry={() => void hubs.refetch()} />;
  }
  const organization = tree.data?.organizations[0];
  const manage = permissions.manageStructure;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('hubs.title')}
        description={t('hubs.description')}
        actions={
          manage && organization ? (
            <Button
              onClick={() =>
                setDialog({
                  mode: 'create',
                  type: 'HUB',
                  parentId: organization.id,
                  parentName: organization.name,
                })
              }
            >
              <Plus /> {t('units.add.HUB')}
            </Button>
          ) : null
        }
      />
      {hubs.data.items.length === 0 ? (
        <StateMessage
          headingLevel="h2"
          action={null}
          title={t('hubs.title')}
          description={t('common.empty')}
        />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>{t('units.fields.name')}</Th>
              <Th>{t('units.fields.code')}</Th>
              <Th>{t('hubs.properties')}</Th>
              {manage ? (
                <Th>
                  <span className="sr-only">{t('common.actions.edit')}</span>
                </Th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {hubs.data.items.map((hub) => (
              <tr key={hub.id}>
                <Td>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{hub.name}</span>
                    <UnitStatusBadge status={hub.status} />
                  </div>
                  {hub.description ? (
                    <p className="text-xs text-muted-foreground">{hub.description}</p>
                  ) : null}
                </Td>
                <Td>{hub.code}</Td>
                <Td>
                  <HubProperties hub={hub} units={units} />
                </Td>
                {manage ? (
                  <Td>
                    <div className="flex justify-end gap-1">
                      <Button variant="outline" size="sm" onClick={() => setEditing(hub)}>
                        <Building2 /> {t('hubs.editProperties')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label={t('common.actions.editNamed', { name: hub.name })}
                        onClick={() =>
                          setDialog({ mode: 'edit', type: 'HUB', id: hub.id, name: hub.name })
                        }
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label={t('common.actions.deleteNamed', { name: hub.name })}
                        onClick={() => {
                          remove.reset();
                          setToDelete(hub);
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
      <HubPropertiesDialog hub={editing} units={units} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => (!open ? setToDelete(null) : undefined)}
        title={t('common.confirmDelete.title', { name: toDelete?.name ?? '' })}
        description={t('common.confirmDelete.description')}
        confirmLabel={t('common.actions.delete')}
        pending={remove.isPending}
        error={remove.isError ? errorMessage(remove.error) : null}
        onConfirm={() => (toDelete ? remove.mutate(toDelete) : undefined)}
      />
    </div>
  );
}

function HubProperties({ hub, units }: { hub: Hub; units: UnitIndex }) {
  const t = useTranslations('admin.hubs');
  if (hub.propertyIds.length === 0) return <span>{t('propertyCount', { count: 0 })}</span>;
  return (
    <ul className="flex flex-col gap-0.5">
      {hub.propertyIds.map((id) => {
        const unit = units.byId.get(id);
        return <li key={id}>{unit ? unitLabel(unit) : id}</li>;
      })}
    </ul>
  );
}

/** Checkbox list of all properties of the HUB's organization (Super Admins only). */
function HubPropertiesDialog({
  hub,
  units,
  onClose,
}: {
  hub: Hub | null;
  units: UnitIndex;
  onClose: () => void;
}) {
  return (
    <Dialog open={hub !== null} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      {hub ? (
        <DialogContent>
          <HubPropertiesForm key={hub.id} hub={hub} units={units} onDone={onClose} />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function HubPropertiesForm({
  hub,
  units,
  onDone,
}: {
  hub: Hub;
  units: UnitIndex;
  onDone: () => void;
}) {
  const t = useTranslations('admin');
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState(() => new Set(hub.propertyIds));
  const properties = units.byType.PROPERTY.filter((p) => p.organizationId === hub.organizationId);
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.PUT('/api/v1/hubs/{id}/properties', {
          params: { path: { id: hub.id } },
          body: { propertyIds: [...selected] },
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

  return (
    <form
      method="post"
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <DialogTitle>{t('hubs.propertiesTitle', { name: hub.name })}</DialogTitle>
      <DialogDescription>{t('hubs.propertiesDescription')}</DialogDescription>
      {save.isError ? <Alert tone="error">{errorMessage(save.error)}</Alert> : null}
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">{t('hubs.properties')}</legend>
        {properties.map((property) => (
          <Checkbox
            key={property.id}
            label={unitLabel(property)}
            checked={selected.has(property.id)}
            onChange={(event) => {
              const next = new Set(selected);
              if (event.target.checked) next.add(property.id);
              else next.delete(property.id);
              setSelected(next);
            }}
          />
        ))}
      </fieldset>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            {t('common.actions.cancel')}
          </Button>
        </DialogClose>
        <Button type="submit" disabled={save.isPending}>
          {t('common.actions.save')}
        </Button>
      </DialogFooter>
    </form>
  );
}
