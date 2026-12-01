import { UserRole } from "@/shared/constants/roles.js";

/**
 * Values of `user_session.session_status`. The column is a plain string in the
 * database, so the allowed values live here.
 */
export enum SessionStatus {
  ACTIVE = "active",
  /** Ended by the user (logout). */
  ENDED = "ended",
  /** Ended by the server (idle timeout). */
  EXPIRED = "expired",
  /** Ended by the server because the account was deactivated. */
  REVOKED = "revoked",
}

/**
 * Roles limited to one active session at a time. A second login while a
 * session is still active is rejected with 409 instead of replacing it.
 */
export const SINGLE_SESSION_ROLES: readonly UserRole[] = [UserRole.KASIR];

export function isSingleSessionRole(role: UserRole): boolean {
  return SINGLE_SESSION_ROLES.includes(role);
}
