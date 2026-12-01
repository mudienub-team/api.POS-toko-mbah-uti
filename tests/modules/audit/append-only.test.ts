import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const MIGRATIONS_DIR = join(ROOT, "prisma", "migrations");
const SRC_DIR = join(ROOT, "src");

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? listFiles(path) : [path];
  });
}

describe("audit_log append-only protection", () => {
  const migrationSql = listFiles(MIGRATIONS_DIR)
    .filter((file) => file.endsWith(".sql"))
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");

  it("has a trigger that blocks row UPDATE and DELETE", () => {
    expect(migrationSql).toMatch(
      /CREATE TRIGGER "audit_log_no_update_delete"\s+BEFORE UPDATE OR DELETE ON "audit_log"\s+FOR EACH ROW/,
    );
  });

  it("has a trigger that blocks TRUNCATE", () => {
    expect(migrationSql).toMatch(
      /CREATE TRIGGER "audit_log_no_truncate"\s+BEFORE TRUNCATE ON "audit_log"\s+FOR EACH STATEMENT/,
    );
  });

  it("never drops the protection in a later migration", () => {
    expect(migrationSql).not.toMatch(/DROP TRIGGER[^;]*audit_log/i);
    expect(migrationSql).not.toMatch(/ALTER TABLE "audit_log"\s+DISABLE TRIGGER/i);
  });
});

describe("application code never mutates audit logs", () => {
  const sourceFiles = listFiles(SRC_DIR).filter(
    (file) => file.endsWith(".ts") && !file.includes(join("src", "generated")),
  );

  it("has no update/delete/upsert call on the auditLog model", () => {
    const forbidden =
      /\bauditLog\s*\.\s*(update|updateMany|upsert|delete|deleteMany)\b/;

    const offenders = sourceFiles.filter((file) =>
      forbidden.test(readFileSync(file, "utf8")),
    );

    expect(offenders).toEqual([]);
  });

  it("has no raw SQL that changes audit_log", () => {
    const forbidden =
      /(UPDATE\s+"?audit_log"?|DELETE\s+FROM\s+"?audit_log"?|TRUNCATE\s+(TABLE\s+)?"?audit_log"?)/i;

    const offenders = sourceFiles.filter((file) =>
      forbidden.test(readFileSync(file, "utf8")),
    );

    expect(offenders).toEqual([]);
  });

  it("registers no HTTP route for audit logs", () => {
    const routerSource = readFileSync(join(SRC_DIR, "routes", "index.ts"), "utf8");
    expect(routerSource).not.toMatch(/audit/i);
  });
});
