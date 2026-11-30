/**
 * Minimal structured logger, no external library: one JSON object per line on
 * stdout/stderr. Never pass secrets (passwords, hashes, tokens) as fields.
 */
type Level = "info" | "warn" | "error";

export type LogFields = Record<string, string | number | boolean | null | undefined>;

function write(level: Level, event: string, fields: LogFields): void {
  const line = JSON.stringify({
    time: new Date().toISOString(),
    level,
    event,
    ...fields,
  });

  // JSON.stringify escapes newlines/control chars, so user-supplied values
  // (e.g. username) cannot forge extra log lines.
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const logger = {
  info: (event: string, fields: LogFields = {}) => write("info", event, fields),
  warn: (event: string, fields: LogFields = {}) => write("warn", event, fields),
  error: (event: string, fields: LogFields = {}) => write("error", event, fields),
};
