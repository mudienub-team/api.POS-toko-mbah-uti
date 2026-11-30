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
}
