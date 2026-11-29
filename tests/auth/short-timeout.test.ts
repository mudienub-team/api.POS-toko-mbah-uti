import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Must run before `@/config` is loaded: a 1-minute idle timeout.
vi.hoisted(() => {
  process.env.SESSION_IDLE_TIMEOUT_MINUTES = "1";
});

vi.mock("@/config/database.js", () => ({
  isDatabaseHealthy: vi.fn(),
  prisma: {
    userAccount: { findUnique: vi.fn() },
    userSession: {
      create: vi.fn(),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}));

import app from "@/app.js";
import { prisma } from "@/config/database.js";

const findSession = vi.mocked(prisma.userSession.findUnique);
const updateMany = vi.mocked(prisma.userSession.updateMany);

const ago = (ms: number) => new Date(Date.now() - ms);
const token = () =>
  jwt.sign({ sub: "7", sid: "11" }, process.env.JWT_SECRET!, {
    algorithm: "HS256",
    expiresIn: "1h",
  });

const session = (lastActivityAt: Date) => ({
  userId: 7n,
  sessionStatus: "active",
  startedAt: ago(10 * 60_000),
  lastActivityAt,
  endedAt: null,
  user: { username: "admin", role: "admin", accountStatus: "active" },
});

const me = () =>
  request(app).get("/api/auth/me").set("Authorization", `Bearer ${token()}`);

beforeEach(() => {
  findSession.mockReset();
  updateMany.mockReset();
  updateMany.mockResolvedValue({ count: 1 } as never);
});

describe("configurable idle timeout (1 minute)", () => {
  it("expires a session idle for more than the configured time", async () => {
    findSession.mockResolvedValue(session(ago(61_000)) as never);

    const res = await me();

    expect(res.status).toBe(401);
    expect(updateMany.mock.calls[0]![0]).toMatchObject({
      data: { sessionStatus: "expired" },
    });
  });

  it("keeps an active user alive: activity is recorded well before the timeout", async () => {
    // Last recorded 50s ago, so with the old fixed 60s write interval nothing
    // would be saved here and the next request (+20s) would expire the session.
    findSession.mockResolvedValue(session(ago(50_000)) as never);

    const res = await me();

    expect(res.status).toBe(200);
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany.mock.calls[0]![0].data).toHaveProperty("lastActivityAt");
  });

  it("still skips the write for very recent activity", async () => {
    findSession.mockResolvedValue(session(ago(5_000)) as never);

    expect((await me()).status).toBe(200);
    expect(updateMany).not.toHaveBeenCalled();
  });
});
