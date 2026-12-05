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
  PROPERTY_CREATED: 'property.created',
  PROPERTY_UPDATED: 'property.updated',
  PROPERTY_DELETED: 'property.deleted',
  PROPERTY_DEPARTMENTS_REPLACED: 'property.departments_replaced',
  DEPARTMENT_CREATED: 'department.created',
  DEPARTMENT_UPDATED: 'department.updated',
  DEPARTMENT_DELETED: 'department.deleted',
  HUB_CREATED: 'hub.created',
  HUB_UPDATED: 'hub.updated',
  HUB_DELETED: 'hub.deleted',
  HUB_PROPERTIES_REPLACED: 'hub.properties_replaced',

  AUTH_LOGIN_SUCCEEDED: 'auth.login_succeeded',
  AUTH_LOGIN_FAILED: 'auth.login_failed',
  AUTH_ACCOUNT_LOCKED: 'auth.account_locked',
  AUTH_LOGOUT: 'auth.logout',
  AUTH_LOGOUT_ALL: 'auth.logout_all',
  AUTH_REFRESH_REUSE_DETECTED: 'auth.refresh_reuse_detected',
  AUTH_PASSWORD_CHANGED: 'auth.password_changed',
  AUTH_PASSWORD_RESET_REQUESTED: 'auth.password_reset_requested',
  AUTH_PASSWORD_RESET_COMPLETED: 'auth.password_reset_completed',
  AUTH_INVITATION_ACCEPTED: 'auth.invitation_accepted',
  AUTH_SESSION_REVOKED: 'auth.session_revoked',
  USER_CREATED: 'user.created',
  USER_UPDATED: 'user.updated',
  USER_DISABLED: 'user.disabled',
  USER_ENABLED: 'user.enabled',
  USER_INVITED: 'user.invited',
  USER_PROFILE_UPDATED: 'user.profile_updated',
  USER_MEMBERSHIPS_REPLACED: 'user.memberships_replaced',
  USER_ADMIN_SCOPES_REPLACED: 'user.admin_scopes_replaced',
  USER_SUBSYSTEM_GRANTS_REPLACED: 'user.subsystem_grants_replaced',
  USER_EMAIL_CHANGE_REQUESTED: 'user.email_change_requested',
  USER_EMAIL_CHANGED: 'user.email_changed',
  SUBSYSTEM_UPDATED: 'subsystem.updated',
  SUBSYSTEM_SYNCED: 'subsystem.synced',
  /** Daily removal of ended sessions and used/expired links (plan.md Phase 7). */
  SYSTEM_TOKENS_PURGED: 'system.tokens_purged',
} as const;

/** One of the {@link AuditAction} values. */
export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];
