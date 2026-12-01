import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const tx = vi.hoisted(() => ({
  userAccount: { findUnique: vi.fn(), updateMany: vi.fn() },
  userSession: { updateMany: vi.fn() },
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
const transaction = vi.mocked(prisma.$transaction);

const ACTOR_ID = 7n;

const token = () =>
  jwt.sign({ sub: ACTOR_ID.toString(), sid: "11" }, process.env.JWT_SECRET!, {
    algorithm: "HS256",
    expiresIn: "1h",
  });

const loginAs = (role: string) =>
  findSession.mockResolvedValue({
    userId: ACTOR_ID,
    sessionStatus: "active",
    startedAt: new Date(Date.now() - 600_000),
    lastActivityAt: new Date(),
    endedAt: null,
    user: { username: "actor", role, accountStatus: "active" },
  } as never);

const stored = (overrides: Record<string, unknown> = {}) => ({
  userId: 21n,
  username: "budi",
  identityData: "Budi Santoso",
  passwordHash: "$2b$04$secret-hash-value",
  role: "kasir",
  accountStatus: "active",
  ...overrides,
});

const patchStatus = (id: string | number | bigint, body: unknown) =>
  request(app)
    .patch(`/api/users/${id}/status`)
    .set("Authorization", `Bearer ${token()}`)
    .send(body as object);

const audits = () =>
  tx.auditLog.create.mock.calls.map(([arg]) => arg.data as Record<string, unknown>);
const parse = (value: unknown) => JSON.parse(value as string);

beforeEach(() => {
  vi.clearAllMocks();
  findSession.mockReset();
  tx.userAccount.findUnique.mockReset();
  tx.userAccount.findUnique.mockResolvedValue(stored() as never);
  tx.userAccount.updateMany.mockResolvedValue({ count: 1 } as never);
  tx.userSession.updateMany.mockResolvedValue({ count: 2 } as never);
  tx.auditLog.create.mockResolvedValue({} as never);
  transaction.mockImplementation(
    (async (fn: (t: typeof tx) => unknown) => fn(tx)) as never,
  );
});

describe("akses PATCH /api/users/:userId/status", () => {
  it("401 tanpa token", async () => {
    const res = await request(app)
      .patch("/api/users/21/status")
      .send({ status: "inactive" });
    expect(res.status).toBe(401);
  });

  it("403 untuk kasir dan tidak ada yang ditulis", async () => {
    loginAs("kasir");
    const res = await patchStatus(21, { status: "inactive" });
    expect(res.status).toBe(403);
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each(["admin", "owner"])("role %s boleh", async (role) => {
    loginAs(role);
    expect((await patchStatus(21, { status: "inactive" })).status).toBe(200);
  });
});

describe("validasi", () => {
  beforeEach(() => loginAs("owner"));

  it.each([
    ["body kosong", {}],
    ["status kosong", { status: "" }],
    ["status tidak dikenal", { status: "suspended" }],
    ["status null", { status: null }],
    ["status bukan string", { status: true }],
    ["reason kosong", { status: "inactive", reason: "  " }],
    ["reason > 500 karakter", { status: "inactive", reason: "a".repeat(501) }],
    ["field tak dikenal", { status: "inactive", role: "admin" }],
  ])("400: %s", async (_name, body) => {
    const res = await patchStatus(21, body);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Validation failed");
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each(["abc", "0", "-1", "99999999999999999999"])("400: userId %s", async (id) => {
    const res = await patchStatus(id, { status: "inactive" });
    expect(res.status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("404 jika user tidak ada", async () => {
    tx.userAccount.findUnique.mockResolvedValue(null as never);
    const res = await patchStatus(21, { status: "inactive" });
    expect(res.status).toBe(404);
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
});

describe("menonaktifkan akun", () => {
  beforeEach(() => loginAs("admin"));

  it("mengubah status, mengakhiri sesi aktif, dan mencatat audit", async () => {
    const res = await patchStatus(21, { status: "inactive", reason: "Resign" });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe("User deactivated");
    expect(res.body.data).toEqual({
      user: {
        userId: "21",
        username: "budi",
        identityData: "Budi Santoso",
        role: "kasir",
        accountStatus: "inactive",
      },
      changed: true,
      revokedSessions: 2,
    });
    expect(JSON.stringify(res.body)).not.toContain("secret-hash-value");

    // record tidak dihapus: hanya status yang diubah (compare-and-swap)
    expect(tx.userAccount.updateMany).toHaveBeenCalledWith({
      where: { userId: 21n, accountStatus: "active" },
      data: { accountStatus: "inactive" },
    });

    // semua sesi aktif ditutup dan lock single-session dilepas
    expect(tx.userSession.updateMany).toHaveBeenCalledTimes(1);
    const [arg] = tx.userSession.updateMany.mock.calls[0] as [
      { where: unknown; data: Record<string, unknown> },
    ];
    expect(arg.where).toEqual({ userId: 21n, sessionStatus: "active" });
    expect(arg.data).toMatchObject({
      sessionStatus: "revoked",
      lockedUserId: null,
    });
    expect(arg.data.endedAt).toBeInstanceOf(Date);

    const [entry] = audits();
    expect(audits()).toHaveLength(1);
    expect(entry).toMatchObject({
      actorUserId: ACTOR_ID,
      actionType: "user.status_change",
      reason: "Resign",
    });
    expect(parse(entry.beforeValue)).toEqual({ userId: "21", accountStatus: "active" });
    expect(parse(entry.afterValue)).toEqual({
      userId: "21",
      accountStatus: "inactive",
      revokedSessions: 2,
    });
  });

  it("berjalan dalam satu transaksi", async () => {
    await patchStatus(21, { status: "inactive" });
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it("gagal audit membatalkan seluruh operasi (500)", async () => {
    tx.auditLog.create.mockRejectedValue(new Error("db down") as never);
    const res = await patchStatus(21, { status: "inactive" });
    expect(res.status).toBe(500);
  });

  it("tetap 200 bila tidak ada sesi aktif (revokedSessions 0)", async () => {
    tx.userSession.updateMany.mockResolvedValue({ count: 0 } as never);
    const res = await patchStatus(21, { status: "inactive" });
    expect(res.body.data.revokedSessions).toBe(0);
    expect(parse(audits()[0]!.afterValue).revokedSessions).toBe(0);
  });
});

describe("mengaktifkan kembali akun", () => {
  beforeEach(() => {
    loginAs("admin");
    tx.userAccount.findUnique.mockResolvedValue(
      stored({ accountStatus: "inactive" }) as never,
    );
  });

  it("mengubah status, mencatat audit, dan tidak menyentuh sesi", async () => {
    const res = await patchStatus(21, { status: "active" });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe("User activated");
    expect(res.body.data.user.accountStatus).toBe("active");
    expect(res.body.data.revokedSessions).toBe(0);
    expect(tx.userSession.updateMany).not.toHaveBeenCalled();

    const [entry] = audits();
    expect(entry!.actionType).toBe("user.status_change");
    expect(parse(entry!.beforeValue)).toEqual({ userId: "21", accountStatus: "inactive" });
    expect(parse(entry!.afterValue)).toEqual({ userId: "21", accountStatus: "active" });
  });
});

describe("tanpa perubahan (idempoten)", () => {
  beforeEach(() => loginAs("admin"));

  it.each([
    ["active", "active"],
    ["inactive", "inactive"],
    ["Active", "active"],
  ])("akun %s diminta %s: 200 tanpa tulis dan tanpa audit", async (current, wanted) => {
    tx.userAccount.findUnique.mockResolvedValue(
      stored({ accountStatus: current }) as never,
    );

    const res = await patchStatus(21, { status: wanted });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe("No changes");
    expect(res.body.data).toMatchObject({ changed: false, revokedSessions: 0 });
    expect(tx.userAccount.updateMany).not.toHaveBeenCalled();
    expect(tx.userSession.updateMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
});

describe("aturan role", () => {
  it("403 mengubah status akun sendiri (juga saat tanpa perubahan)", async () => {
    loginAs("owner");
    tx.userAccount.findUnique.mockResolvedValue(
      stored({ userId: ACTOR_ID, role: "owner" }) as never,
    );

    const res = await patchStatus(ACTOR_ID, { status: "inactive" });

    expect(res.status).toBe(403);
    expect(tx.userAccount.updateMany).not.toHaveBeenCalled();
    expect(tx.userSession.updateMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("403 admin menonaktifkan akun owner", async () => {
    loginAs("admin");
    tx.userAccount.findUnique.mockResolvedValue(stored({ role: "owner" }) as never);

    const res = await patchStatus(21, { status: "inactive" });

    expect(res.status).toBe(403);
    expect(res.body.message).toBe("Only an owner can modify an owner account");
    expect(tx.userSession.updateMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("owner boleh menonaktifkan owner lain", async () => {
    loginAs("owner");
    tx.userAccount.findUnique.mockResolvedValue(stored({ role: "owner" }) as never);
    expect((await patchStatus(21, { status: "inactive" })).status).toBe(200);
  });

  it("admin boleh menonaktifkan admin lain", async () => {
    loginAs("admin");
    tx.userAccount.findUnique.mockResolvedValue(stored({ role: "admin" }) as never);
    expect((await patchStatus(21, { status: "inactive" })).status).toBe(200);
  });
});

describe("konkurensi", () => {
  beforeEach(() => loginAs("admin"));

  it("409 dan tidak ada sesi/audit ditulis bila status sudah diubah request lain", async () => {
    tx.userAccount.updateMany.mockResolvedValue({ count: 0 } as never);

    const res = await patchStatus(21, { status: "inactive" });

    expect(res.status).toBe(409);
    expect(tx.userSession.updateMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
});
