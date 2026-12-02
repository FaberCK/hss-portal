/**
 * Audit action codes (plan.md section 6.2: the audit log stores codes, not localized
 * text). Format: `<entity>.<verb>`. The web app translates them for the audit screen.
 */
export const AuditAction = {
  ORGANIZATION_CREATED: 'organization.created',
  ORGANIZATION_UPDATED: 'organization.updated',
  ORGANIZATION_DELETED: 'organization.deleted',
  DIVISION_CREATED: 'division.created',
  DIVISION_UPDATED: 'division.updated',
  DIVISION_DELETED: 'division.deleted',
  FACILITY_CREATED: 'facility.created',
  FACILITY_UPDATED: 'facility.updated',
  FACILITY_DELETED: 'facility.deleted',
  DEPARTMENT_CREATED: 'department.created',
  DEPARTMENT_UPDATED: 'department.updated',
  DEPARTMENT_DELETED: 'department.deleted',
  HUB_CREATED: 'hub.created',
  HUB_UPDATED: 'hub.updated',
  HUB_DELETED: 'hub.deleted',
  HUB_FACILITIES_REPLACED: 'hub.facilities_replaced',
} as const;

/** One of the {@link AuditAction} values. */
export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];
