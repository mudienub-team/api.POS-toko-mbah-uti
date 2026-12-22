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
  PRICE_CHANGE_REQUEST = "price.change_request",
  PRICE_CHANGE_REJECT = "price.change_reject",
  PRODUCT_CREATE = "product.create",
  PRODUCT_UPDATE = "product.update",
  PRODUCT_STATUS_CHANGE = "product.status_change",
  VARIANT_CREATE = "variant.create",
  VARIANT_UPDATE = "variant.update",
  VARIANT_STATUS_CHANGE = "variant.status_change",
  STOCK_ADJUSTMENT = "stock.adjustment",
  BATCH_TRACKING_CHANGE = "product.batch_tracking_change",
  BATCH_CREATE = "batch.create",
  BATCH_UPDATE = "batch.update",
  BARCODE_CREATE = "barcode.create",
  BARCODE_UPDATE = "barcode.update",
  BARCODE_GENERATE = "barcode.generate",
  CATEGORY_CREATE = "category.create",
  CATEGORY_UPDATE = "category.update",
  BRAND_CREATE = "brand.create",
  BRAND_UPDATE = "brand.update",
  SUPPLIER_CREATE = "supplier.create",
  SUPPLIER_UPDATE = "supplier.update",
  SUPPLIER_STATUS_CHANGE = "supplier.status_change",
}

const ACTION_VALUES: readonly string[] = Object.values(AuditAction);

export function isAuditAction(value: unknown): value is AuditAction {
  return typeof value === "string" && ACTION_VALUES.includes(value);
}
