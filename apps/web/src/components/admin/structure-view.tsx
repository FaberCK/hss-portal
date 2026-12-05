'use client';

import { type OrgTree, type OrgUnitType, type UnitStatus } from '@portal/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, ListChecks, Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type ReactNode, useState } from 'react';
import { ConfirmDialog } from '@/components/admin/confirm-dialog';
import { PageHeader } from '@/components/admin/page-header';
import {
  PropertyDepartmentsDialog,
  type PropertyDepartmentsTarget,
} from '@/components/admin/property-departments-dialog';
import { UnitStatusBadge } from '@/components/admin/status-badge';
import { UnitDialog, type UnitDialogTarget } from '@/components/admin/unit-dialog';
import { LoadError, PageSkeleton, StateMessage } from '@/components/portal/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useAdminPermissions } from '@/lib/admin/permissions';
import { adminKeys, useOrgTree } from '@/lib/admin/queries';
import { deleteUnit } from '@/lib/admin/unit-api';
import { sessionKeys } from '@/lib/session';
import { useErrorMessage } from '@/lib/use-error-message';

/** A unit chosen for deletion. */
interface DeleteTarget {
  type: OrgUnitType;
  id: string;
  name: string;
}

/** Callbacks shared by all tree rows. */
interface RowActions {
  edit: (type: OrgUnitType, id: string, name: string) => void;
  add: (type: OrgUnitType, parentId: string, parentName: string) => void;
  remove: (target: DeleteTarget) => void;
  departments: (target: NonNullable<PropertyDepartmentsTarget>) => void;
}

/**
 * Structure screen (plan.md section 11): the tree Organization → Division → Property →
 * Department with add/edit/delete per row. Super Admins manage every level; Admins see
 * their part of the tree (filtered by the API) and edit their properties' data.
 *
 * Departments come from the organization's catalog (`/admin/departments`, Phase 6a):
 * a property's "Departments" button chooses which ones it has, so department rows here
 * have no actions of their own.
 */
export function StructureView() {
  const t = useTranslations('admin');
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const permissions = useAdminPermissions();
  const tree = useOrgTree();
  const [dialog, setDialog] = useState<UnitDialogTarget>(null);
  const [toDelete, setToDelete] = useState<DeleteTarget | null>(null);
  const [departmentsOf, setDepartmentsOf] = useState<PropertyDepartmentsTarget>(null);

  const remove = useMutation({
    mutationFn: (target: DeleteTarget) => deleteUnit(target.type, target.id),
    onSuccess: async () => {
      setToDelete(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.all }),
        queryClient.invalidateQueries({ queryKey: sessionKeys.access }),
      ]);
    },
  });

  const actions: RowActions = {
    edit: (type, id, name) => setDialog({ mode: 'edit', type, id, name }),
    add: (type, parentId, parentName) => setDialog({ mode: 'create', type, parentId, parentName }),
    remove: (target) => {
      remove.reset();
      setToDelete(target);
    },
    departments: setDepartmentsOf,
  };

  if (tree.isPending) return <PageSkeleton />;
  if (tree.isError) {
    return <LoadError message={errorMessage(tree.error)} onRetry={() => void tree.refetch()} />;
  }
  const organizations = tree.data.organizations;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('structure.title')}
        description={t('structure.description')}
        actions={
          permissions.manageStructure && organizations.length === 0 ? (
            <Button onClick={() => setDialog({ mode: 'create', type: 'ORGANIZATION' })}>
              <Plus /> {t('units.add.ORGANIZATION')}
            </Button>
          ) : null
        }
      />
      {organizations.length === 0 ? (
        <StateMessage
          headingLevel="h2"
          action={null}
          title={t('structure.emptyTitle')}
          description={
            permissions.manageStructure
              ? t('structure.emptyDescription')
              : t('structure.emptyAdmin')
          }
        />
      ) : (
        <Card className="p-3">
          <StructureTree tree={tree.data} actions={actions} />
        </Card>
      )}
      <UnitDialog target={dialog} onClose={() => setDialog(null)} />
      <PropertyDepartmentsDialog target={departmentsOf} onClose={() => setDepartmentsOf(null)} />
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

function StructureTree({ tree, actions }: { tree: OrgTree; actions: RowActions }) {
  const t = useTranslations('admin.structure');
  const permissions = useAdminPermissions();
  const all = permissions.manageStructure;
  return (
    <ul aria-label={t('tree')} className="flex flex-col">
      {tree.organizations.map((org) => (
        <TreeRow
          key={org.id}
          type="ORGANIZATION"
          node={org}
          actions={actions}
          canEdit={all}
          canDelete={all}
          childType={all ? 'DIVISION' : undefined}
        >
          {org.divisions.map((division) => (
            <TreeRow
              key={division.id}
              type="DIVISION"
              node={division}
              actions={actions}
              canEdit={all}
              canDelete={all}
              childType={all ? 'PROPERTY' : undefined}
            >
              {division.properties.map((property) => {
                const manages = permissions.canManageDepartmentsOf(property.id);
                return (
                  <TreeRow
                    key={property.id}
                    type="PROPERTY"
                    node={property}
                    actions={actions}
                    canEdit={permissions.canEditProperty(property.id)}
                    canDelete={all}
                    onDepartments={
                      manages
                        ? () =>
                            actions.departments({
                              id: property.id,
                              name: property.name,
                              organizationId: org.id,
                            })
                        : undefined
                    }
                  >
                    {property.departments.map((department) => (
                      <TreeRow
                        key={department.id}
                        type="DEPARTMENT"
                        node={department}
                        actions={actions}
                        canEdit={false}
                        canDelete={false}
                      />
                    ))}
                  </TreeRow>
                );
              })}
            </TreeRow>
          ))}
        </TreeRow>
      ))}
    </ul>
  );
}

/** Props of {@link TreeRow}. */
interface TreeRowProps {
  type: OrgUnitType;
  node: { id: string; name: string; code: string; status: UnitStatus };
  actions: RowActions;
  canEdit: boolean;
  canDelete: boolean;
  /** Level that can be added below this row, if the caller may add one. */
  childType?: 'DIVISION' | 'PROPERTY';
  /** Properties: opens the choice of catalog departments, if the caller may change it. */
  onDepartments?: () => void;
  children?: ReactNode;
}

/**
 * One unit with a disclosure button for its children (`aria-expanded`), so the tree is
 * operable with the keyboard and announced correctly without a custom tree widget.
 */
function TreeRow({
  type,
  node,
  actions,
  canEdit,
  canDelete,
  childType,
  onDepartments,
  children,
}: TreeRowProps) {
  const t = useTranslations('admin');
  const scopeTypes = useTranslations('common.scopeTypes');
  const [expanded, setExpanded] = useState(true);
  const hasChildren = Array.isArray(children) ? children.length > 0 : Boolean(children);
  const groupId = `unit-${node.id}`;

  return (
    <li className="flex flex-col">
      <div className="group flex flex-wrap items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted">
        {hasChildren ? (
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-expanded={expanded}
            aria-controls={groupId}
            aria-label={
              expanded
                ? t('common.actions.collapse', { name: node.name })
                : t('common.actions.expand', { name: node.name })
            }
            onClick={() => setExpanded(!expanded)}
          >
            <ChevronRight className={expanded ? 'rotate-90' : 'rtl:rotate-180'} />
          </Button>
        ) : (
          <span className="size-7" aria-hidden />
        )}
        <span className="text-xs text-muted-foreground">{scopeTypes(type)}</span>
        <span className="font-medium">{node.name}</span>
        <span className="text-xs text-muted-foreground">{node.code}</span>
        <UnitStatusBadge status={node.status} />
        <span className="ms-auto flex flex-wrap gap-1">
          {childType ? (
            <Button
              variant="ghost"
              size="sm"
              aria-label={t(`units.addIn.${childType}`, { parent: node.name })}
              onClick={() => actions.add(childType, node.id, node.name)}
            >
              <Plus /> {t(`units.add.${childType}`)}
            </Button>
          ) : null}
          {onDepartments ? (
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('departments.assign.open', { name: node.name })}
              onClick={onDepartments}
            >
              <ListChecks /> {t('departments.assign.button')}
            </Button>
          ) : null}
          {canEdit ? (
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label={t('common.actions.editNamed', { name: node.name })}
              onClick={() => actions.edit(type, node.id, node.name)}
            >
              <Pencil />
            </Button>
          ) : null}
          {canDelete ? (
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label={t('common.actions.deleteNamed', { name: node.name })}
              onClick={() => actions.remove({ type, id: node.id, name: node.name })}
            >
              <Trash2 />
            </Button>
          ) : null}
        </span>
      </div>
      {hasChildren ? (
        <ul
          id={groupId}
          hidden={!expanded}
          className="flex flex-col border-s border-border ps-4 ms-5"
        >
          {children}
        </ul>
      ) : null}
    </li>
  );
}
