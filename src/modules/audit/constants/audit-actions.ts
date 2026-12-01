/**
 * Values of `audit_log.action_type`. The column is a plain string in the
 * database, so the allowed values live here (one central list, like
 * `ACCESS_MATRIX`). Add a new member when a module needs to record a new kind
 * of event.
 */
export enum AuditAction {
  AUTH_LOGIN = "auth.login",
  AUTH_LOGOUT = "auth.logout",
  USER_CREATE = "user.create",
  USER_UPDATE = "user.update",
  USER_ROLE_CHANGE = "user.role_change",
  USER_STATUS_CHANGE = "user.status_change",
  PRICE_CHANGE = "price.change",
  STOCK_ADJUSTMENT = "stock.adjustment",
}

const ACTION_VALUES: readonly string[] = Object.values(AuditAction);

export function isAuditAction(value: unknown): value is AuditAction {
  return typeof value === "string" && ACTION_VALUES.includes(value);
}
