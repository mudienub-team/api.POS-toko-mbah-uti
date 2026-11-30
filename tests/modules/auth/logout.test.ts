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
) =>
  jwt.sign(payload, process.env.JWT_SECRET!, {
    algorithm: "HS256",
    expiresIn: "1h",
    ...options,
  });

const session = (overrides: Record<string, unknown> = {}) => ({
  userId: 7n,
  sessionStatus: "active",
  startedAt: ago(10 * MIN),
  lastActivityAt: ago(10_000),
  endedAt: null,
  user: { username: "admin", role: "admin", accountStatus: "active" },
  ...overrides,
});

const logout = (token?: string) => {
  const req = request(app).post("/api/auth/logout");
  return token ? req.set("Authorization", `Bearer ${token}`) : req;
};

beforeEach(() => {
  findSession.mockReset();
  updateMany.mockReset();
  updateMany.mockResolvedValue({ count: 1 } as never);
});

describe("POST /api/auth/logout", () => {
  it("200 and ends only the session of the token used", async () => {
    findSession.mockResolvedValue(session() as never);

    const res = await logout(sign());

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Logout successful", data: {} });
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany.mock.calls[0]![0]).toMatchObject({
      where: { sessionId: 11n, sessionStatus: "active" },
      data: { sessionStatus: "ended" },
    });
    expect(updateMany.mock.calls[0]![0].data.endedAt).toBeInstanceOf(Date);
  });

  it("401 without a token, and nothing is written", async () => {
    const res = await logout();

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ message: "Authentication required", data: null });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("401 with an expired token, and the session is marked expired", async () => {
    const res = await logout(sign(undefined, { expiresIn: -10 }));

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Token has expired");
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany.mock.calls[0]![0]).toMatchObject({
      where: { sessionId: 11n, userId: 7n, sessionStatus: "active" },
      data: { sessionStatus: "expired" },
    });
  });

  it("401 on a second logout, because the session is already ended", async () => {
    findSession.mockResolvedValueOnce(session() as never);
    expect((await logout(sign())).status).toBe(200);

    findSession.mockResolvedValueOnce(
      session({ sessionStatus: "ended", endedAt: ago(1000) }) as never,
    );
    const res = await logout(sign());

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Session is no longer valid");
  });

  it("the token stops working right after logout", async () => {
    findSession.mockResolvedValueOnce(session() as never);
    await logout(sign());

    findSession.mockResolvedValueOnce(
      session({ sessionStatus: "ended", endedAt: new Date() }) as never,
    );
    const res = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${sign()}`);

    expect(res.status).toBe(401);
  });

  it("401 when the session was idle for too long (and marks it expired)", async () => {
    findSession.mockResolvedValue(
      session({ lastActivityAt: ago(31 * MIN) }) as never,
    );

    const res = await logout(sign());

    expect(res.status).toBe(401);
    expect(updateMany.mock.calls[0]![0]).toMatchObject({
      data: { sessionStatus: "expired" },
    });
  });
});
