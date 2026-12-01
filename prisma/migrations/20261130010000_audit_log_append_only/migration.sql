-- Make "audit_log" append-only (immutable) at the database level.
--
-- Rows can be INSERTed but never changed or removed. The triggers fire for
-- every client (Prisma, raw SQL, psql, other services), not just this app.

CREATE OR REPLACE FUNCTION "audit_log_reject_mutation"() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'audit_log is append-only: % is not allowed', TG_OP;
END;
$$ LANGUAGE plpgsql;

-- Row-level: blocks UPDATE and DELETE (including cascades from other tables).
CREATE TRIGGER "audit_log_no_update_delete"
BEFORE UPDATE OR DELETE ON "audit_log"
FOR EACH ROW EXECUTE FUNCTION "audit_log_reject_mutation"();

-- Statement-level: blocks TRUNCATE, which does not fire row-level triggers.
CREATE TRIGGER "audit_log_no_truncate"
BEFORE TRUNCATE ON "audit_log"
FOR EACH STATEMENT EXECUTE FUNCTION "audit_log_reject_mutation"();
