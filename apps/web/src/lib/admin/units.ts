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
        path: [hub.name],
      });
    }
  }
  return { byId, byType };
}

/**
 * Display label of a unit: its path through the tree.
 * @param unit Indexed unit.
 */
export function unitLabel(unit: UnitInfo): string {
  return unit.path.join(' › ');
}
