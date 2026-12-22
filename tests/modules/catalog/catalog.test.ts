import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const model = () => ({
    count: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  });
  return {
    category: model(),
    brand: model(),
    auditLog: { create: vi.fn() },
    userSession: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
});

vi.mock("@/config/database.js", () => ({ isDatabaseHealthy: vi.fn(), prisma: db }));

import app from "@/app.js";

function loginAs(role: string) {
  db.userSession.findUnique.mockResolvedValue({
    sessionId: 1n,
    userId: 1n,
    sessionStatus: "active",
    lastActivityAt: new Date(),
    endedAt: null,
    user: { userId: 1n, username: "u", role, accountStatus: "active" },
  });
}

function send(method: "get" | "post" | "patch" | "delete", path: string, body?: object) {
  const token = jwt.sign({ sub: "1", sid: "1" }, process.env.JWT_SECRET!);
  return request(app)[method](`/api${path}`).set("Authorization", `Bearer ${token}`).send(body);
}

const RESOURCES = [
  ["categories", "category", "categoryId", "categoryName"],
  ["brands", "brand", "brandId", "brandName"],
] as const;

describe.each(RESOURCES)("%s", (path, key, idKey, nameKey) => {
  const row = (name: string) => ({ [idKey]: 1n, [nameKey]: name });

  beforeEach(() => {
    vi.clearAllMocks();
    db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
    db[key].count.mockResolvedValue(1);
    db[key].findMany.mockResolvedValue([row("Snack")]);
    db[key].findUnique.mockResolvedValue(row("Snack"));
    db[key].create.mockResolvedValue(row("Mie Instan"));
    db[key].update.mockResolvedValue(row("Minuman"));
  });

  it.each(["owner", "admin", "kasir"])("lets %s list", async (role) => {
    loginAs(role);

    const res = await send("get", `/${path}`);

    expect(res.status).toBe(200);
    expect(res.body.data[path]).toEqual([{ [idKey]: "1", [nameKey]: "Snack" }]);
  });

  it("creates with a normalized name and writes the audit log", async () => {
    loginAs("admin");

    const res = await send("post", `/${path}`, { [nameKey]: "  Mie   Instan " });

    expect(res.status).toBe(201);
    expect(db[key].create).toHaveBeenCalledWith({ data: { [nameKey]: "Mie Instan" } });
    expect(db.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it("returns 409 when the name already exists", async () => {
    loginAs("admin");
    db[key].create.mockRejectedValue(Object.assign(new Error("duplicate"), { code: "P2002" }));

    expect((await send("post", `/${path}`, { [nameKey]: "snack" })).status).toBe(409);
  });

  it("renames and writes the audit log", async () => {
    loginAs("admin");

    const res = await send("patch", `/${path}/1`, { [nameKey]: "Minuman" });

    expect(res.status).toBe(200);
    expect(res.body.data.changed).toBe(true);
    expect(db.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it.each(["owner", "kasir"])("returns 403 when %s writes", async (role) => {
    loginAs(role);

    expect((await send("post", `/${path}`, { [nameKey]: "X" })).status).toBe(403);
    expect((await send("patch", `/${path}/1`, { [nameKey]: "X" })).status).toBe(403);
  });

  it("forbids permanent delete even for admin", async () => {
    loginAs("admin");

    expect((await send("delete", `/${path}/1`)).status).toBe(403);
  });
});
