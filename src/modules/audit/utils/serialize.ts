/**
 * Keys whose values must never be written to the audit trail (credentials and
 * secrets). Matched case-insensitively anywhere in the object tree, so
 * `passwordHash`, `newPassword` and `accessToken` are all covered.
 */
const SENSITIVE_KEY_PATTERN = /password|secret|token/i;

export const REDACTED_VALUE = "[REDACTED]";

function replacer(key: string, value: unknown): unknown {
  if (SENSITIVE_KEY_PATTERN.test(key)) {
    return REDACTED_VALUE;
  }
  // JSON.stringify cannot handle BigInt natively (ids are BigInt here).
  if (typeof value === "bigint") {
    return value.toString();
  }
  return value;
}

/**
 * Turns a before/after snapshot into the JSON text stored in the audit log.
 *
 * - `undefined` / `null` -> `null` (nothing to record, e.g. `before` of a create)
 * - BigInt -> string; Date -> ISO string; Prisma Decimal -> string (via toJSON)
 * - credential-like keys are redacted
 */
export function serializeAuditValue(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  return JSON.stringify(value, replacer) ?? null;
}
