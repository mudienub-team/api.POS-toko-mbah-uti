import { z } from "zod";

export const AUDIT_REASON_MAX_LENGTH = 500;

/**
 * Reusable validation for a user-supplied audit reason. Modules can plug it
 * into their own request schemas so the same rule applies everywhere.
 */
export const auditReasonSchema = z
  .string()
  .trim()
  .min(1, "Reason must not be empty")
  .max(
    AUDIT_REASON_MAX_LENGTH,
    `Reason must be at most ${AUDIT_REASON_MAX_LENGTH} characters`,
  );
