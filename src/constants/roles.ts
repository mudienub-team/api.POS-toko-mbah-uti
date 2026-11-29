/**
 * Application-level roles. Stored as plain strings in `user_account.role`;
 * the database itself has no enum, so validation happens here.
 */
export enum UserRole {
  KASIR = "kasir",
  ADMIN = "admin",
  OWNER = "owner",
}

const ROLE_VALUES: readonly string[] = Object.values(UserRole);

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && ROLE_VALUES.includes(value);
}
