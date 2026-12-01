import { prisma } from "@/config/database.js";
import type { AuditLog, Prisma } from "@/generated/prisma/client.js";
import { isAuditAction, type AuditAction } from "../constants/audit-actions.js";
import { AUDIT_REASON_MAX_LENGTH } from "../schemas/audit.schema.js";
import { serializeAuditValue } from "../utils/serialize.js";

/**
 * Anything that can create an audit row: the global Prisma client or the `tx`
 * object of `prisma.$transaction(...)`.
 */
export type AuditDb = Pick<Prisma.TransactionClient, "auditLog">;

export interface RecordAuditInput {
  /** User who performed the action (`req.user.userId` is accepted as-is). */
  actorUserId: bigint | number | string;
  action: AuditAction;
  /** State before the change. Omit for events that create something. */
  before?: unknown;
  /** State after the change. Omit for events that delete something. */
  after?: unknown;
  reason?: string | null;
}

/**
 * Appends one entry to the audit trail. This is the ONLY write path to
 * `audit_log`: there is no update or delete function, and the database
 * rejects UPDATE / DELETE / TRUNCATE on the table (see the
 * `audit_log_append_only` migration).
 *
 * Pass the transaction client as `db` to make the audit entry atomic with the
 * business change: if either fails, both roll back.
 *
 * ```ts
 * await prisma.$transaction(async (tx) => {
 *   const updated = await tx.productVariant.update({ ... });
 *   await recordAudit(
 *     {
 *       actorUserId: req.user!.userId,
 *       action: AuditAction.PRICE_CHANGE,
 *       before: { sellingPrice: old },
 *       after: { sellingPrice: updated.sellingPrice },
 *       reason,
 *     },
 *     tx,
 *   );
 * });
 * ```
 *
 * Errors are not swallowed: a failed audit write must fail the operation it
 * describes, otherwise changes could happen without a trace.
 */
export async function recordAudit(
  input: RecordAuditInput,
  db: AuditDb = prisma,
): Promise<AuditLog> {
  if (!isAuditAction(input.action)) {
    throw new Error(`Unknown audit action: ${String(input.action)}`);
  }

  return db.auditLog.create({
    data: {
      actorUserId: BigInt(input.actorUserId),
      // Set from the application (UTC), like the session timestamps, so it
      // does not depend on the database timezone.
      eventTime: new Date(),
      actionType: input.action,
      beforeValue: serializeAuditValue(input.before),
      afterValue: serializeAuditValue(input.after),
      reason: normalizeReason(input.reason),
    },
  });
}

function normalizeReason(reason: string | null | undefined): string | null {
  const trimmed = reason?.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > AUDIT_REASON_MAX_LENGTH) {
    throw new Error(
      `Audit reason must be at most ${AUDIT_REASON_MAX_LENGTH} characters`,
    );
  }
  return trimmed;
}
