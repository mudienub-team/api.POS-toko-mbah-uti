import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

const MIN = 60_000;
const ago = (ms: number) => new Date(Date.now() - ms);

const sign = (
  payload: Record<string, unknown> = { sub: "7", sid: "11" },
  options: jwt.SignOptions = {},
  secret = process.env.JWT_SECRET!,
) =>
  jwt.sign(payload, secret, { algorithm: "HS256", expiresIn: "1h", ...options });

const session = (overrides: Record<string, unknown> = {}) => ({
  userId: 7n,
  sessionStatus: "active",
  startedAt: ago(10 * MIN),
  lastActivityAt: ago(5 * MIN),
  endedAt: null,
  user: { username: "admin", role: "admin", accountStatus: "active" },
  ...overrides,
});

const me = (token?: string) => {
  const req = request(app).get("/api/auth/me");
  return token ? req.set("Authorization", `Bearer ${token}`) : req;
};

beforeEach(() => {
  findSession.mockReset();
  updateMany.mockReset();
  updateMany.mockResolvedValue({ count: 1 } as never);
});

describe("authenticate (token + session)", () => {
  it("200 with a valid token and an active session", async () => {
    findSession.mockResolvedValue(session() as never);

    const res = await me(sign());

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      userId: "7",
      username: "admin",
      role: "admin",
      sessionId: "11",
    });
  });

  it("takes the role from the database, not from the token", async () => {
    findSession.mockResolvedValue(
      session({ user: { username: "admin", role: "owner", accountStatus: "active" } }) as never,
    );

    const res = await me(sign({ sub: "7", sid: "11", role: "kasir" }));

    expect(res.body.data.role).toBe("owner");
  });

  it("401 without a token", async () => {
    const res = await me();

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ message: "Authentication required", data: null });
    expect(findSession).not.toHaveBeenCalled();
  });

  it("401 with a token signed by another secret", async () => {
    const res = await me(sign(undefined, {}, "another-secret-another-secret-12345"));

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Invalid token");
    expect(findSession).not.toHaveBeenCalled();
  });

  it("401 with an expired token", async () => {
    const res = await me(sign(undefined, { expiresIn: -10 }));

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Token has expired");
  });

  it("401 when the token has no session id", async () => {
    const res = await me(sign({ sub: "7" }));

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Invalid token");
  });

  it("401 when the session does not exist", async () => {
    findSession.mockResolvedValue(null);

    const res = await me(sign());

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Session is no longer valid");
  });

  it("401 when the session belongs to a different user", async () => {
    findSession.mockResolvedValue(session({ userId: 99n }) as never);

    const res = await me(sign());

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Session is no longer valid");
  });

  it.each(["ended", "expired"])("401 when the session status is %s", async (status) => {
    findSession.mockResolvedValue(session({ sessionStatus: status }) as never);

    const res = await me(sign());

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Session is no longer valid");
  });

  it("401 when ended_at is set", async () => {
    findSession.mockResolvedValue(session({ endedAt: ago(MIN) }) as never);

    expect((await me(sign())).status).toBe(401);
  });

  it("401 and marks the session expired after the idle timeout", async () => {
    findSession.mockResolvedValue(
      session({ lastActivityAt: ago(31 * MIN) }) as never,
    );

    const res = await me(sign());

    expect(res.status).toBe(401);
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany.mock.calls[0]![0]).toMatchObject({
      where: { sessionId: 11n, sessionStatus: "active" },
      data: { sessionStatus: "expired" },
    });
  });

  it("falls back to started_at when last_activity_at is null", async () => {
    findSession.mockResolvedValue(
      session({ lastActivityAt: null, startedAt: ago(31 * MIN) }) as never,
    );

    expect((await me(sign())).status).toBe(401);
  });

  it("401 when the account has been deactivated", async () => {
    findSession.mockResolvedValue(
      session({ user: { username: "admin", role: "admin", accountStatus: "inactive" } }) as never,
    );

    const res = await me(sign());

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Session is no longer valid");
  });

  it("refreshes last_activity_at when it is older than a minute", async () => {
    findSession.mockResolvedValue(session({ lastActivityAt: ago(5 * MIN) }) as never);

    await me(sign());

    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany.mock.calls[0]![0]).toMatchObject({
      where: { sessionId: 11n, sessionStatus: "active" },
    });
    expect(updateMany.mock.calls[0]![0].data).toHaveProperty("lastActivityAt");
  });

  it("does not write when activity was recorded within the last minute", async () => {
    findSession.mockResolvedValue(session({ lastActivityAt: ago(10_000) }) as never);

    const res = await me(sign());

    expect(res.status).toBe(200);
    expect(updateMany).not.toHaveBeenCalled();
  });
});


describe("expired token", () => {
  it("marks the session expired so it cannot be used again", async () => {
    const res = await me(sign(undefined, { expiresIn: -10 }));

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Token has expired");
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany.mock.calls[0]![0]).toMatchObject({
      where: { sessionId: 11n, userId: 7n, sessionStatus: "active" },
      data: { sessionStatus: "expired" },
    });
  });

  it("does not touch any session when the expired token has a bad signature", async () => {
    const res = await me(
      sign(undefined, { expiresIn: -10 }, "another-secret-another-secret-12345"),
    );

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Invalid token");
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("still answers 401 if the database fails while expiring the session", async () => {
    updateMany.mockRejectedValue(new Error("connection refused"));

    const res = await me(sign(undefined, { expiresIn: -10 }));

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Token has expired");
  });
});
