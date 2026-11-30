/**
 * Machine-readable codes returned in `data.code` of login errors, so clients
 * can branch on them without parsing the (human-readable) message.
 */
export enum AuthErrorCode {
  /** Unknown username or wrong password (deliberately indistinguishable). */
  INVALID_CREDENTIALS = "INVALID_CREDENTIALS",
  /** Credentials are correct but the account is not `active`. */
  ACCOUNT_INACTIVE = "ACCOUNT_INACTIVE",
  /** Credentials are correct but the account's role is not a known role. */
  ACCOUNT_ROLE_INVALID = "ACCOUNT_ROLE_INVALID",
  /** Single-session account (kasir) already has an active session (HTTP 409). */
  SESSION_ALREADY_ACTIVE = "SESSION_ALREADY_ACTIVE",
}
