import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/config/database.js", () => ({
  isDatabaseHealthy: vi.fn(),
  prisma: {
    userAccount: { findUnique: vi.fn() },
    userSession: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}));

import app from "@/app.js";
import { prisma } from "@/config/database.js";
import { hashPassword } from "@/shared/utils/password.js";

const findUser = vi.mocked(prisma.userAccount.findUnique);
const createSession = vi.mocked(prisma.userSession.create);
const findActiveSession = vi.mocked(prisma.userSession.findFirst);
const findSession = vi.mocked(prisma.userSession.findUnique);
const updateMany = vi.mocked(prisma.userSession.updateMany);

const MIN = 60_000;
const ago = (ms: number) => new Date(Date.now() - ms);

let passwordHash: string;

const user = (role: string) => ({
  userId: 7n,
  identityData: "Kasir Toko",
  username: "kasir1",
  passwordHash,
  role,
  accountStatus: "active",
});

const activeRow = (overrides: Record<string, unknown> = {}) => ({
  sessionId: 5n,
  startedAt: ago(20 * MIN),
  lastActivityAt: ago(2 * MIN),
  ...overrides,
});

const uniqueViolation = () =>
  Object.assign(new Error("Unique constraint failed"), { code: "P2002" });

const login = () =>
  request(app)
    .post("/api/auth/login")
    .send({ username: "kasir1", password: "Rahasia123" });

const token = () =>
  jwt.sign({ sub: "7", sid: "11" }, process.env.JWT_SECRET!, {
    algorithm: "HS256",
    expiresIn: "1h",
  });

beforeAll(async () => {
  passwordHash = await hashPassword("Rahasia123");
});

beforeEach(() => {
  findUser.mockReset();
  createSession.mockReset();
  findActiveSession.mockReset();
  findSession.mockReset();
  updateMany.mockReset();
  createSession.mockResolvedValue({ sessionId: 11n } as never);
  updateMany.mockResolvedValue({ count: 1 } as never);
  findActiveSession.mockResolvedValue(null);
});

describe("single session for kasir", () => {
  it("200 and locks the account when no session is active", async () => {
    findUser.mockResolvedValue(user("kasir") as never);

    const res = await login();

    expect(res.status).toBe(200);
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(createSession.mock.calls[0]![0]).toMatchObject({
      data: { userId: 7n, lockedUserId: 7n, sessionStatus: "active" },
    });
  });

  it("409 with the active session details when one is still active", async () => {
    findUser.mockResolvedValue(user("kasir") as never);
    const lastActivityAt = ago(2 * MIN);
    findActiveSession.mockResolvedValue(
      activeRow({ lastActivityAt }) as never,
    );

    const res = await login();

    expect(res.status).toBe(409);
    expect(res.body.data.code).toBe("SESSION_ALREADY_ACTIVE");
    expect(res.body.data.activeSession).toEqual({
      sessionId: "5",
      startedAt: expect.any(String),
      lastActivityAt: lastActivityAt.toISOString(),
      expiresAt: new Date(lastActivityAt.getTime() + 30 * MIN).toISOString(),
    });
    expect(createSession).not.toHaveBeenCalled();
    expect(res.body).not.toHaveProperty("token");
  });

  it("does not reveal the session before the password is verified", async () => {
    findUser.mockResolvedValue(user("kasir") as never);

    const res = await request(app)
      .post("/api/auth/login")
      .send({ username: "kasir1", password: "wrong" });

    expect(res.status).toBe(401);
    expect(findActiveSession).not.toHaveBeenCalled();
  });

  it("expires an idle leftover session and lets the login through", async () => {
    findUser.mockResolvedValue(user("kasir") as never);
    findActiveSession.mockResolvedValue(
      activeRow({ lastActivityAt: ago(31 * MIN) }) as never,
    );

    const res = await login();

    expect(res.status).toBe(200);
    expect(updateMany.mock.calls[0]![0]).toMatchObject({
      where: { sessionId: 5n, sessionStatus: "active" },
      data: { sessionStatus: "expired", lockedUserId: null },
    });
    expect(createSession).toHaveBeenCalledTimes(1);
  });

  it("409 when a concurrent login wins the race (unique violation)", async () => {
    findUser.mockResolvedValue(user("kasir") as never);
    findActiveSession
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(activeRow() as never);
    createSession.mockRejectedValueOnce(uniqueViolation());

    const res = await login();

    expect(res.status).toBe(409);
    expect(res.body.data.activeSession.sessionId).toBe("5");
    expect(createSession).toHaveBeenCalledTimes(1);
  });

  it("retries once when the blocking session ended during the race", async () => {
    findUser.mockResolvedValue(user("kasir") as never);
    createSession
      .mockRejectedValueOnce(uniqueViolation())
      .mockResolvedValueOnce({ sessionId: 12n } as never);

    const res = await login();

    expect(res.status).toBe(200);
    expect(createSession).toHaveBeenCalledTimes(2);
  });

  it("rethrows unrelated database errors as 500", async () => {
    findUser.mockResolvedValue(user("kasir") as never);
    createSession.mockRejectedValueOnce(new Error("connection refused"));

    const res = await login();

    expect(res.status).toBe(500);
  });

  it.each(["admin", "owner"])("%s keeps multi-device login (no lock)", async (role) => {
    findUser.mockResolvedValue(user(role) as never);

    const res = await login();

    expect(res.status).toBe(200);
    expect(findActiveSession).not.toHaveBeenCalled();
    expect(createSession.mock.calls[0]![0].data).not.toHaveProperty(
      "lockedUserId",
    );
  });
});

describe("lock release", () => {
  const sessionRow = (overrides: Record<string, unknown> = {}) => ({
    userId: 7n,
    sessionStatus: "active",
    startedAt: ago(10 * MIN),
    lastActivityAt: ago(10_000),
    endedAt: null,
    user: { username: "kasir1", role: "kasir", accountStatus: "active" },
    ...overrides,
  });

  it("logout releases the lock", async () => {
    findSession.mockResolvedValue(sessionRow() as never);

    const res = await request(app)
      .post("/api/auth/logout")
      .set("Authorization", `Bearer ${token()}`);

    expect(res.status).toBe(200);
    expect(updateMany.mock.calls[0]![0]).toMatchObject({
      where: { sessionId: 11n, sessionStatus: "active" },
      data: { sessionStatus: "ended", lockedUserId: null },
    });
  });

  it("idle timeout releases the lock", async () => {
    findSession.mockResolvedValue(
      sessionRow({ lastActivityAt: ago(31 * MIN) }) as never,
    );

    const res = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${token()}`);

    expect(res.status).toBe(401);
    expect(updateMany.mock.calls[0]![0]).toMatchObject({
      data: { sessionStatus: "expired", lockedUserId: null },
    });
  });

  it("token expiry releases the lock", async () => {
    const expired = jwt.sign({ sub: "7", sid: "11" }, process.env.JWT_SECRET!, {
      algorithm: "HS256",
      expiresIn: -10,
    });

    const res = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${expired}`);

    expect(res.status).toBe(401);
    expect(updateMany.mock.calls[0]![0]).toMatchObject({
      where: { sessionId: 11n, userId: 7n, sessionStatus: "active" },
      data: { sessionStatus: "expired", lockedUserId: null },
    });
  });

  it("can log in again right after logout", async () => {
    findUser.mockResolvedValue(user("kasir") as never);
    findActiveSession.mockResolvedValueOnce(activeRow() as never);
    expect((await login()).status).toBe(409);

    findSession.mockResolvedValue(sessionRow() as never);
    await request(app)
      .post("/api/auth/logout")
      .set("Authorization", `Bearer ${token()}`);

    findActiveSession.mockResolvedValue(null);
    expect((await login()).status).toBe(200);
  });
});
