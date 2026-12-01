import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const tx = vi.hoisted(() => ({
  userAccount: { findUnique: vi.fn(), updateMany: vi.fn() },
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

/** Makes the user lookup (by id) return `user`; username lookups return `taken`. */
function seed(user: ReturnType<typeof stored> | null, taken: unknown = null) {
  tx.userAccount.findUnique.mockImplementation((async ({
    where,
  }: {
    where: { userId?: bigint; username?: string };
  }) => (where.userId !== undefined ? user : taken)) as never);
}

const patch = (id: string | number | bigint, body: unknown) =>
  request(app)
    .patch(`/api/users/${id}`)
    .set("Authorization", `Bearer ${token()}`)
    .send(body as object);

const auditCalls = () =>
  tx.auditLog.create.mock.calls.map(
    ([arg]) => arg.data as Record<string, unknown>,
  );
const auditOf = (action: string) =>
  auditCalls().find((data) => data.actionType === action);
const parse = (value: unknown) => JSON.parse(value as string);

beforeEach(() => {
  vi.clearAllMocks();
  findSession.mockReset();
  tx.userAccount.findUnique.mockReset();
  seed(stored());
  tx.userAccount.updateMany.mockResolvedValue({ count: 1 } as never);
  tx.auditLog.create.mockResolvedValue({} as never);
  transaction.mockImplementation(
    (async (fn: (t: typeof tx) => unknown) => fn(tx)) as never,
  );
});

describe("akses PATCH /api/users/:userId", () => {
  it("401 tanpa token", async () => {
    const res = await request(app).patch("/api/users/21").send({ identityData: "Baru" });
    expect(res.status).toBe(401);
  });

  it("403 untuk kasir dan tidak ada yang ditulis", async () => {
    loginAs("kasir");

    const res = await patch(21, { identityData: "Baru" });

    expect(res.status).toBe(403);
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each(["admin", "owner"])("role %s boleh mengubah", async (role) => {
    loginAs(role);
    expect((await patch(21, { identityData: "Baru" })).status).toBe(200);
  });
});

describe("validasi", () => {
  beforeEach(() => loginAs("owner"));

  it.each([
    ["body kosong", {}],
    ["hanya reason", { reason: "tanpa perubahan" }],
    ["role tidak dikenal", { role: "superuser" }],
    ["role null", { role: null }],
    ["username terlalu pendek", { username: "ab" }],
    ["username berisi spasi", { username: "bu di" }],
    ["username bukan string", { username: 123 }],
    ["nama kosong", { identityData: "   " }],
    ["nama > 255 karakter", { identityData: "a".repeat(256) }],
    ["reason kosong", { identityData: "Baru", reason: "  " }],
    ["reason > 500 karakter", { identityData: "Baru", reason: "a".repeat(501) }],
    ["field tak dikenal: passwordHash", { passwordHash: "x", identityData: "Baru" }],
    ["field tak dikenal: password", { password: "rahasia123" }],
    ["field tak dikenal: accountStatus", { accountStatus: "inactive" }],
    ["field tak dikenal: userId", { userId: "99", identityData: "Baru" }],
  ])("400: %s", async (_name, body) => {
    const res = await patch(21, body);

    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Validation failed");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("menyebut field yang bermasalah", async () => {
    const res = await patch(21, { role: "superuser", username: "ab" });

    const fields = res.body.data.errors.map((e: { field: string }) => e.field);
    expect(fields).toEqual(expect.arrayContaining(["role", "username"]));
  });

  it.each(["abc", "0", "-1", "1.5", "007", "9223372036854775808"])(
    "400 untuk userId tidak valid %s",
    async (id) => {
      const res = await patch(id, { identityData: "Baru" });

      expect(res.status).toBe(400);
      expect(res.body.data.errors[0].field).toBe("userId");
      expect(transaction).not.toHaveBeenCalled();
    },
  );
});

describe("404", () => {
  it("user tidak ditemukan", async () => {
    loginAs("owner");
    seed(null);

    const res = await patch(999, { identityData: "Baru" });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: "User not found", data: null });
    expect(tx.userAccount.updateMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
});

describe("ubah data", () => {
  beforeEach(() => loginAs("admin"));

  it("mengubah identityData dan mencatat nilai sebelum/sesudah ke audit", async () => {
    const res = await patch(21, { identityData: "Budi S. Wijaya", reason: "Koreksi nama" });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe("User updated");
    expect(res.body.data).toEqual({
      user: {
        userId: "21",
        username: "budi",
        identityData: "Budi S. Wijaya",
        role: "kasir",
        accountStatus: "active",
      },
      changedFields: ["identityData"],
    });
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);

    expect(tx.userAccount.updateMany).toHaveBeenCalledWith({
      where: {
        userId: 21n,
        username: "budi",
        identityData: "Budi Santoso",
        role: "kasir",
      },
      data: { identityData: "Budi S. Wijaya" },
    });

    expect(auditCalls()).toHaveLength(1);
    const audit = auditOf("user.update")!;
    expect(audit).toMatchObject({ actorUserId: ACTOR_ID, reason: "Koreksi nama" });
    expect(parse(audit.beforeValue)).toEqual({ userId: "21", identityData: "Budi Santoso" });
    expect(parse(audit.afterValue)).toEqual({ userId: "21", identityData: "Budi S. Wijaya" });
  });

  it("mengubah username; audit hanya memuat field yang berubah", async () => {
    await patch(21, { username: "budi.s", identityData: "Budi Santoso" });

    const audit = auditOf("user.update")!;
    expect(parse(audit.beforeValue)).toEqual({ userId: "21", username: "budi" });
    expect(parse(audit.afterValue)).toEqual({ userId: "21", username: "budi.s" });
    expect(tx.userAccount.updateMany.mock.calls[0]![0].data).toEqual({ username: "budi.s" });
  });

  it("nilai di-trim sebelum dibandingkan dan disimpan", async () => {
    await patch(21, { username: "  budi.s  ", identityData: "  Budi Baru " });

    expect(tx.userAccount.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { username: "budi.s" } }),
    );
    expect(tx.userAccount.updateMany.mock.calls[0]![0].data).toEqual({
      username: "budi.s",
      identityData: "Budi Baru",
    });
  });

  it("audit tidak memuat password hash", async () => {
    await patch(21, { identityData: "Baru", username: "budi.baru" });

    for (const audit of auditCalls()) {
      const stored = `${audit.beforeValue} ${audit.afterValue} ${audit.reason}`;
      expect(stored).not.toContain("secret-hash-value");
      expect(stored).not.toMatch(/password/i);
    }
  });

  it("reason bersifat opsional", async () => {
    await patch(21, { identityData: "Baru" });

    expect(auditOf("user.update")!.reason).toBeNull();
  });

  it("nilai yang sama dengan sekarang: 200, tanpa tulis dan tanpa audit", async () => {
    const res = await patch(21, { username: "budi", identityData: "Budi Santoso", role: "kasir" });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe("No changes");
    expect(res.body.data.changedFields).toEqual([]);
    expect(res.body.data.user.username).toBe("budi");
    expect(tx.userAccount.updateMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
});

describe("ubah role", () => {
  it("mencatat user.role_change dengan role sebelum dan sesudah", async () => {
    loginAs("owner");

    const res = await patch(21, { role: "admin", reason: "Dipromosikan" });

    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe("admin");
    expect(res.body.data.changedFields).toEqual(["role"]);

    expect(auditCalls()).toHaveLength(1);
    const audit = auditOf("user.role_change")!;
    expect(audit).toMatchObject({ actorUserId: ACTOR_ID, reason: "Dipromosikan" });
    expect(parse(audit.beforeValue)).toEqual({ userId: "21", role: "kasir" });
    expect(parse(audit.afterValue)).toEqual({ userId: "21", role: "admin" });
  });

  it("data dan role sekaligus: dua catatan audit, masing-masing dengan field-nya", async () => {
    loginAs("owner");

    const res = await patch(21, { role: "admin", identityData: "Budi Manajer", reason: "Promosi" });

    expect(res.body.data.changedFields).toEqual(["identityData", "role"]);
    expect(auditCalls()).toHaveLength(2);

    const update = auditOf("user.update")!;
    expect(parse(update.beforeValue)).toEqual({ userId: "21", identityData: "Budi Santoso" });
    expect(parse(update.afterValue)).toEqual({ userId: "21", identityData: "Budi Manajer" });
    expect(update.reason).toBe("Promosi");

    const role = auditOf("user.role_change")!;
    expect(parse(role.beforeValue)).toEqual({ userId: "21", role: "kasir" });
    expect(parse(role.afterValue)).toEqual({ userId: "21", role: "admin" });
    expect(role.reason).toBe("Promosi");
  });

  it("update dan audit berjalan di satu transaksi", async () => {
    loginAs("owner");

    await patch(21, { role: "admin" });

    expect(transaction).toHaveBeenCalledTimes(1);
  });
});

describe("aturan role", () => {
  it("admin tidak boleh mengubah akun owner (403), walau tanpa perubahan nyata", async () => {
    loginAs("admin");
    seed(stored({ role: "owner" }));

    for (const body of [{ identityData: "Hack" }, { role: "kasir" }, { role: "owner" }]) {
      const res = await patch(21, body);
      expect(res.status).toBe(403);
      expect(res.body.message).toBe("Only an owner can modify an owner account");
    }
    expect(tx.userAccount.updateMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("admin tidak boleh memberi role owner (403)", async () => {
    loginAs("admin");

    const res = await patch(21, { role: "owner" });

    expect(res.status).toBe(403);
    expect(res.body.message).toBe("Only an owner can assign the owner role");
    expect(tx.userAccount.updateMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("admin boleh mengubah role kasir <-> admin", async () => {
    loginAs("admin");
    expect((await patch(21, { role: "admin" })).status).toBe(200);

    seed(stored({ role: "admin" }));
    expect((await patch(21, { role: "kasir" })).status).toBe(200);
  });

  it("owner boleh memberi role owner dan mengubah akun owner lain", async () => {
    loginAs("owner");
    expect((await patch(21, { role: "owner" })).status).toBe(200);

    seed(stored({ role: "owner" }));
    expect((await patch(21, { role: "admin" })).status).toBe(200);
  });

  it.each(["admin", "owner"])("%s tidak boleh mengubah role sendiri (403)", async (role) => {
    loginAs(role);
    seed(stored({ userId: ACTOR_ID, role }));

    const res = await patch(ACTOR_ID, { role: role === "owner" ? "admin" : "kasir" });

    expect(res.status).toBe(403);
    expect(res.body.message).toBe("You cannot change your own role");
    expect(tx.userAccount.updateMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("boleh mengubah data diri sendiri, juga mengirim role yang sama", async () => {
    loginAs("admin");
    seed(stored({ userId: ACTOR_ID, role: "admin" }));

    const res = await patch(ACTOR_ID, { identityData: "Nama Baru", role: "admin" });

    expect(res.status).toBe(200);
    expect(res.body.data.changedFields).toEqual(["identityData"]);
    expect(auditOf("user.role_change")).toBeUndefined();
  });
});

describe("konflik dan kegagalan", () => {
  beforeEach(() => loginAs("admin"));

  it("409 jika username sudah dipakai user lain, tanpa tulis atau audit", async () => {
    seed(stored(), { userId: 3n });

    const res = await patch(21, { username: "sari" });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ message: "Username is already taken", data: null });
    expect(tx.userAccount.updateMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("409 saat dua request balapan di username (constraint unik P2002)", async () => {
    tx.userAccount.updateMany.mockRejectedValue(Object.assign(new Error("dup"), { code: "P2002" }));

    const res = await patch(21, { username: "sari" });

    expect(res.status).toBe(409);
    expect(res.body.message).toBe("Username is already taken");
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("409 jika akun diubah request lain di antara baca dan tulis, tanpa audit", async () => {
    tx.userAccount.updateMany.mockResolvedValue({ count: 0 } as never);

    const res = await patch(21, { identityData: "Baru" });

    expect(res.status).toBe(409);
    expect(res.body.message).toBe("User was changed by another request, please retry");
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("500 jika penulisan audit gagal (transaksi dibatalkan)", async () => {
    tx.auditLog.create.mockRejectedValue(new Error("audit down"));

    const res = await patch(21, { identityData: "Baru" });

    expect(res.status).toBe(500);
  });

  it("jika audit kedua gagal, error tetap dilempar sehingga seluruh transaksi rollback", async () => {
    loginAs("owner");
    tx.auditLog.create
      .mockResolvedValueOnce({} as never)
      .mockRejectedValueOnce(new Error("audit down"));

    const res = await patch(21, { role: "admin", identityData: "Baru" });

    expect(res.status).toBe(500);
  });
});
