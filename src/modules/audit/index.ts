/**
 * Public API of the audit module. Other modules should import from here
 * instead of reaching into individual files.
 *
 * The module intentionally exposes no router: the audit trail is append-only,
 * so there is no endpoint that can edit or delete a log entry.
 */
export { AuditAction } from "./constants/audit-actions.js";
export {
  recordAudit,
  type AuditDb,
  type RecordAuditInput,
} from "./services/audit.service.js";
export {
  AUDIT_REASON_MAX_LENGTH,
  auditReasonSchema,
} from "./schemas/audit.schema.js";
