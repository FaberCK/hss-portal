import { type GrantScopeType, type OrgTree, type UnitStatus } from '@portal/shared';

/** A unit of the structure tree with its place in it. */
export interface UnitInfo {
  type: GrantScopeType;
  id: string;
  name: string;
  code: string;
  status: UnitStatus;
  organizationId: string;
  /** Set for departments and properties. */
  propertyId?: string;
  /** Departments: the catalog department (the `id` is the department at the property). */
  departmentId?: string;
  /** HUBs: their properties. */
  propertyIds?: string[];
  /** Names from the division down to the unit (e.g. "North > Hotel A > Kitchen"). */
  path: string[];
}

/** Lookup tables built from `GET /org/tree`. */
export interface UnitIndex {
  byId: Map<string, UnitInfo>;
  /** Units per level, in tree order. */
  byType: Record<GrantScopeType, UnitInfo[]>;
}

/**
 * Flattens the tree into lookups, so screens can show names for ids (memberships,
 * grants, HUB properties) and offer units of one level in pickers. The tree is already
 * filtered by scope on the API, so an Admin only ever sees their part.
 * @param tree Response of `GET /org/tree`.
 */
export function indexTree(tree: OrgTree | undefined): UnitIndex {
  const byId = new Map<string, UnitInfo>();
  const byType: Record<GrantScopeType, UnitInfo[]> = {
    ORGANIZATION: [],
    DIVISION: [],
    PROPERTY: [],
    HUB: [],
    DEPARTMENT: [],
  };
  const add = (info: UnitInfo): void => {
    byId.set(info.id, info);
    byType[info.type].push(info);
  };
  for (const org of tree?.organizations ?? []) {
    const base = { organizationId: org.id, status: org.status };
    add({
      ...base,
      type: 'ORGANIZATION',
      id: org.id,
      name: org.name,
      code: org.code,
      path: [org.name],
    });
    for (const division of org.divisions) {
      add({
        ...base,
        type: 'DIVISION',
        id: division.id,
        name: division.name,
        code: division.code,
        status: division.status,
        path: [division.name],
      });
      for (const property of division.properties) {
        const path = [division.name, property.name];
        add({
          ...base,
          type: 'PROPERTY',
          id: property.id,
          name: property.name,
          code: property.code,
          status: property.status,
          propertyId: property.id,
          path,
        });
        for (const department of property.departments) {
          add({
            ...base,
            type: 'DEPARTMENT',
            id: department.id,
            departmentId: department.departmentId,
            name: department.name,
            code: department.code,
            status: department.status,
            propertyId: property.id,
            path: [...path, department.name],
          });
        }
      }
    }
    for (const hub of org.hubs) {
      add({
        ...base,
        type: 'HUB',
        id: hub.id,
        name: hub.name,
        code: hub.code,
        status: hub.status,
        propertyIds: hub.propertyIds,
        path: [hub.name],
      });
    }
  }
  return { byId, byType };
}

/** A catalog department as offered in filters: one entry however many properties use it. */
export interface CatalogDepartmentOption {
  departmentId: string;
  name: string;
  code: string;
}

/**
 * Catalog departments used by the properties in the index (optionally one property),
 * by name. The index only holds the caller's part of the tree.
 * @param units Indexed tree.
 * @param propertyId Only departments of this property.
 */
export function catalogDepartments(
  units: UnitIndex,
  propertyId?: string,
): CatalogDepartmentOption[] {
  const byId = new Map<string, CatalogDepartmentOption>();
  for (const unit of units.byType.DEPARTMENT) {
    if (!unit.departmentId || (propertyId && unit.propertyId !== propertyId)) continue;
    byId.set(unit.departmentId, {
      departmentId: unit.departmentId,
      name: unit.name,
      code: unit.code,
    });
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Display label of a unit: its path through the tree.
 * @param unit Indexed unit.
 */
export function unitLabel(unit: UnitInfo): string {
  return unit.path.join(' › ');
}
