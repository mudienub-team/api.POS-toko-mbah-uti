import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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
import { hashPassword } from "@/shared/utils/password.js";

const findUser = vi.mocked(prisma.userAccount.findUnique);
const createSession = vi.mocked(prisma.userSession.create);

let passwordHash: string;

const baseUser = () => ({
  userId: 7n,
  identityData: "Admin Toko",
  username: "admin",
  passwordHash,
  role: "admin",
  accountStatus: "active",
});

beforeAll(async () => {
  passwordHash = await hashPassword("Rahasia123");
});

beforeEach(() => {
  findUser.mockReset();
  createSession.mockReset();
  createSession.mockResolvedValue({ sessionId: 11n } as never);
});

describe("POST /api/auth/login", () => {
  it("200 + token bound to a newly created session", async () => {
    findUser.mockResolvedValue(baseUser() as never);

    const res = await request(app)
      .post("/api/auth/login")
      .send({ username: "admin", password: "Rahasia123" });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe("Login successful");
    expect(res.body.data.user).toEqual({
      userId: "7",
      username: "admin",
      identityData: "Admin Toko",
      role: "admin",
    });
    expect(JSON.stringify(res.body)).not.toContain(passwordHash);

    const payload = jwt.verify(
      res.body.data.token,
      process.env.JWT_SECRET!,
    ) as jwt.JwtPayload;
    expect(payload).toMatchObject({ sub: "7", sid: "11" });

    expect(createSession).toHaveBeenCalledTimes(1);
    expect(createSession.mock.calls[0]![0]).toMatchObject({
      data: { userId: 7n, sessionStatus: "active" },
    });
  });

  it("creates a separate session for each login (multi-device)", async () => {
    findUser.mockResolvedValue(baseUser() as never);
    createSession
      .mockResolvedValueOnce({ sessionId: 11n } as never)
      .mockResolvedValueOnce({ sessionId: 12n } as never);

    const login = () =>
      request(app)
        .post("/api/auth/login")
        .send({ username: "admin", password: "Rahasia123" });

    const [a, b] = [await login(), await login()];
    const sid = (token: string) =>
      (jwt.decode(token) as jwt.JwtPayload).sid as string;

    expect(sid(a.body.data.token)).toBe("11");
    expect(sid(b.body.data.token)).toBe("12");
    expect(createSession).toHaveBeenCalledTimes(2);
  });

  it("401 on wrong password, without creating a session", async () => {
    findUser.mockResolvedValue(baseUser() as never);

    const res = await request(app)
      .post("/api/auth/login")
      .send({ username: "admin", password: "salah" });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      message: "Invalid username or password",
      data: null,
    });
    expect(createSession).not.toHaveBeenCalled();
  });

  it("401 with the same message when the user does not exist", async () => {
    findUser.mockResolvedValue(null);

    const res = await request(app)
      .post("/api/auth/login")
      .send({ username: "ghost", password: "whatever" });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      message: "Invalid username or password",
      data: null,
    });
  });

  it("403 when the account is not active (correct password)", async () => {
    findUser.mockResolvedValue({
      ...baseUser(),
      accountStatus: "inactive",
    } as never);

    const res = await request(app)
      .post("/api/auth/login")
      .send({ username: "admin", password: "Rahasia123" });

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ message: "Account is not active", data: null });
    expect(createSession).not.toHaveBeenCalled();
  });

  it("400 with field errors when the body is invalid", async () => {
    const res = await request(app).post("/api/auth/login").send({});

    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Validation failed");
    expect(res.body.data.errors.map((e: { field: string }) => e.field)).toEqual(
      ["username", "password"],
    );
    expect(findUser).not.toHaveBeenCalled();
  });

  it("400 on malformed JSON", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Content-Type", "application/json")
      .send("{bad json");

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Invalid JSON body", data: null });
  });

  it("500 with generic message when the database throws", async () => {
    findUser.mockRejectedValue(new Error("connection refused"));

    const res = await request(app)
      .post("/api/auth/login")
      .send({ username: "admin", password: "Rahasia123" });

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ message: "Internal server error", data: null });
  });
});
