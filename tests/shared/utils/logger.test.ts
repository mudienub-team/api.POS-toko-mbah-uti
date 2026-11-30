import { afterEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/shared/utils/logger.js";

afterEach(() => vi.restoreAllMocks());

describe("logger", () => {
  it("writes one JSON line with time, level and event", () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});

    logger.warn("auth.login.failed", { username: "admin", ip: undefined });

    expect(spy).toHaveBeenCalledTimes(1);
    const line = String(spy.mock.calls[0]![0]);
    expect(line).not.toContain("\n");
    expect(JSON.parse(line)).toMatchObject({
      level: "warn",
      event: "auth.login.failed",
      username: "admin",
    });
  });

  it("cannot be tricked into forging extra lines via field values", () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});

    logger.warn("auth.login.failed", { username: 'x"\n{"event":"fake"}' });

    const line = String(spy.mock.calls[0]![0]);
    expect(line.split("\n")).toHaveLength(1);
    expect(JSON.parse(line).event).toBe("auth.login.failed");
  });
});
