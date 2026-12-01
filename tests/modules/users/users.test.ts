import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const tx = vi.hoisted(() => ({
  userAccount: { findUnique: vi.fn(), create: vi.fn() },
  auditLog: { create: vi.fn() },
}));

vi.mock("@/config/database.js", () => ({
  isDatabaseHealthy: vi.fn(),
  prisma: {
    userAccount: { count: vi.fn(), findMany: vi.fn() },
    userSession: { findUnique: vi.fn(), updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import app from "@/app.js";
import { prisma } from "@/config/database.js";

const findSession = vi.mocked(prisma.userSession.findUnique);
const count = vi.mocked(prisma.userAccount.count);
const findMany = vi.mocked(prisma.userAccount.findMany);
const transaction = vi.mocked(prisma.$transaction);

const token = () =>
  jwt.sign({ sub: "7", sid: "11" }, process.env.JWT_SECRET!, {
    algorithm: "HS256",
    expiresIn: "1h",
  });

const loginAs = (role: string) =>
  findSession.mockResolvedValue({
    userId: 7n,
    sessionStatus: "active",
    startedAt: new Date(Date.now() - 600_000),
    lastActivityAt: new Date(),
    endedAt: null,
    user: { username: "actor", role, accountStatus: "active" },
  } as never);

const row = (overrides: Record<string, unknown> = {}) => ({
  userId: 21n,
  username: "budi",
  identityData: "Budi Santoso",
  passwordHash: "$2b$04$hash",
  role: "kasir",
  accountStatus: "active",
  ...overrides,
});

const get = (query = "") =>
  request(app).get(`/api/users${query}`).set("Authorization", `Bearer ${token()}`);
const post = (body: unknown) =>
  request(app).post("/api/users").set("Authorization", `Bearer ${token()}`).send(body as object);

const validBody = {
  username: "budi",
  identityData: "Budi Santoso",
  password: "rahasia123",
  role: "kasir",
};

beforeEach(() => {
  vi.clearAllMocks();
  findSession.mockReset();
  tx.userAccount.findUnique.mockResolvedValue(null);
  tx.userAccount.create.mockImplementation(async ({ data }) => row(data));
  tx.auditLog.create.mockResolvedValue({} as never);
  transaction.mockImplementation((async (fn: (t: typeof tx) => unknown) => fn(tx)) as never);
  count.mockResolvedValue(0 as never);
  findMany.mockResolvedValue([] as never);
});

describe("akses endpoint /api/users", () => {
  it("401 tanpa token", async () => {
    expect((await request(app).get("/api/users")).status).toBe(401);
    expect((await request(app).post("/api/users").send(validBody)).status).toBe(401);
  });

  it.each(["admin", "owner"])("role %s boleh GET dan POST", async (role) => {
    loginAs(role);
    expect((await get()).status).toBe(200);
    expect((await post(validBody)).status).toBe(201);
  });

  it("role kasir ditolak 403 dan tidak ada yang ditulis", async () => {
    loginAs("kasir");

    expect((await get()).status).toBe(403);
    const res = await post(validBody);

    expect(res.status).toBe(403);
    expect(transaction).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });
});

describe("GET /api/users", () => {
  it("mengembalikan daftar tanpa passwordHash, dengan paginasi", async () => {
    loginAs("admin");
    count.mockResolvedValue(45 as never);
    findMany.mockResolvedValue([row(), row({ userId: 22n, username: "sari" })] as never);

    const res = await get("?page=2&limit=10");

    expect(res.status).toBe(200);
    expect(res.body.data.users).toHaveLength(2);
    expect(res.body.data.users[0]).toEqual({
      userId: "21",
      username: "budi",
      identityData: "Budi Santoso",
      role: "kasir",
      accountStatus: "active",
    });
    expect(JSON.stringify(res.body)).not.toContain("passwordHash");
    expect(res.body.data.pagination).toEqual({ page: 2, limit: 10, total: 45, totalPages: 5 });
    expect(findMany.mock.calls[0]![0]).toMatchObject({ skip: 10, take: 10 });
  });

  it("memfilter berdasarkan role dan search", async () => {
    loginAs("owner");

    await get("?role=admin&search=bud");

    expect(findMany.mock.calls[0]![0]!.where).toMatchObject({
      role: "admin",
      OR: [
        { username: { contains: "bud", mode: "insensitive" } },
        { identityData: { contains: "bud", mode: "insensitive" } },
      ],
    });
  });

  it.each(["?role=hacker", "?page=0", "?limit=1000", "?limit=abc"])(
    "400 untuk query tidak valid %s",
    async (query) => {
      loginAs("admin");
      const res = await get(query);
      expect(res.status).toBe(400);
      expect(res.body.message).toBe("Validation failed");
    },
  );
});

describe("POST /api/users", () => {
  it("201: membuat user, hash password, dan mencatat audit dalam transaksi", async () => {
    loginAs("admin");

    const res = await post({ ...validBody, role: "owner" });

    expect(res.status).toBe(201);
    expect(res.body.message).toBe("User created");
    expect(res.body.data.user).toMatchObject({
      userId: "21",
      username: "budi",
      role: "owner",
      accountStatus: "active",
    });
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);

    const data = tx.userAccount.create.mock.calls[0]![0].data;
    expect(data.passwordHash).not.toBe("rahasia123");
    expect(await bcrypt.compare("rahasia123", data.passwordHash)).toBe(true);

    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
    const audit = tx.auditLog.create.mock.calls[0]![0].data;
    expect(audit).toMatchObject({
      actorUserId: 7n,
      actionType: "user.create",
      beforeValue: null,
    });
    expect(JSON.parse(audit.afterValue)).toEqual({
      userId: "21",
      username: "budi",
      identityData: "Budi Santoso",
      role: "owner",
      accountStatus: "active",
    });
    expect(audit.afterValue).not.toContain("rahasia123");
    expect(audit.afterValue).not.toContain(data.passwordHash);
  });

  it("409 jika username sudah dipakai, tanpa membuat user atau audit", async () => {
    loginAs("admin");
    tx.userAccount.findUnique.mockResolvedValue({ userId: 3n } as never);

    const res = await post(validBody);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ message: "Username is already taken", data: null });
    expect(tx.userAccount.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("409 saat dua request balapan (constraint unik P2002)", async () => {
    loginAs("admin");
    tx.userAccount.create.mockRejectedValue(Object.assign(new Error("dup"), { code: "P2002" }));

    const res = await post(validBody);

    expect(res.status).toBe(409);
    expect(res.body.message).toBe("Username is already taken");
  });

  it("500 dan user tidak tersimpan jika penulisan audit gagal", async () => {
    loginAs("admin");
    tx.auditLog.create.mockRejectedValue(new Error("audit down"));

    const res = await post(validBody);

    expect(res.status).toBe(500);
  });

  it("username di-trim sebelum dicek dan disimpan", async () => {
    loginAs("admin");

    await post({ ...validBody, username: "  budi  " });

    expect(tx.userAccount.findUnique.mock.calls[0]![0].where).toEqual({ username: "budi" });
    expect(tx.userAccount.create.mock.calls[0]![0].data.username).toBe("budi");
  });

  it.each([
    ["role tidak dikenal", { role: "superuser" }, "role"],
    ["role kosong", { role: undefined }, "role"],
    ["password terlalu pendek", { password: "short" }, "password"],
    ["password > 72 byte", { password: "a".repeat(73) }, "password"],
    ["username terlalu pendek", { username: "ab" }, "username"],
    ["username berisi spasi", { username: "bu di" }, "username"],
    ["nama kosong", { identityData: "  " }, "identityData"],
  ])("400: %s", async (_name, patch, field) => {
    loginAs("admin");

    const res = await post({ ...validBody, ...patch });

    expect(res.status).toBe(400);
    expect(res.body.data.errors.map((e: { field: string }) => e.field)).toContain(field);
    expect(transaction).not.toHaveBeenCalled();
  });
});
