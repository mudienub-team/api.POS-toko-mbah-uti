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
    deleteMany: vi.fn(),
  });
  return {
    supplier: model(),
    supplierProduct: model(),
    productVariant: model(),
    auditLog: model(),
    userSession: model(),
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
});

vi.mock("@/config/database.js", () => ({ isDatabaseHealthy: vi.fn(), prisma: db }));

import app from "@/app.js";

const supplier = (overrides: Record<string, unknown> = {}) => ({
  supplierId: 1n,
  supplierName: "Agen A",
  supplierType: "agen",
  contact: "Budi",
  phone: "081234567890",
  address: "Jl. Mawar 1",
  deliveryTime: null,
  returnPolicy: null,
  supplierStatus: "active",
  supplierProducts: [],
  ...overrides,
});

const link = (isPrimary: boolean) => ({
  supplierProductId: 3n,
  supplierId: 1n,
  variantId: 5n,
  supplierPrice: { equals: (v: number) => v === 2500, toString: () => "2500" },
  isPrimary,
});

const newSupplier = {
  supplierName: "Agen A",
  supplierType: "agen",
  contact: "Budi",
  phone: "081234567890",
  address: "Jl. Mawar 1",
};

function tokenFor(role: string) {
  db.userSession.findUnique.mockResolvedValue({
    sessionId: 1n,
    userId: 7n,
    sessionStatus: "active",
    startedAt: new Date(),
    lastActivityAt: new Date(),
    endedAt: null,
    user: { userId: 7n, username: role, role, accountStatus: "active" },
  });
  const token = jwt.sign({ sub: "7", sid: "1" }, process.env.JWT_SECRET!, { expiresIn: "1h" });
  return `Bearer ${token}`;
}

const auditActions = () => db.auditLog.create.mock.calls.map(([arg]) => arg.data.actionType);

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation((run: (tx: unknown) => unknown) => run(db));
  db.supplier.findUnique.mockResolvedValue(supplier());
  db.supplier.create.mockResolvedValue(supplier());
  db.supplierProduct.findMany.mockResolvedValue([]);
});

describe("supplier API", () => {
  it("creates a supplier and records an audit entry", async () => {
    const res = await request(app)
      .post("/api/suppliers")
      .set("Authorization", tokenFor("admin"))
      .send(newSupplier);

    expect(res.status).toBe(201);
    expect(res.body.data.supplier).toMatchObject({ supplierId: "1", status: "active" });
    expect(auditActions()).toEqual(["supplier.create"]);
  });

  it("returns 400 listing every missing required field", async () => {
    const res = await request(app)
      .post("/api/suppliers")
      .set("Authorization", tokenFor("admin"))
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.data.errors.map((e: { field: string }) => e.field)).toEqual(
      Object.keys(newSupplier),
    );
  });

  it.each([{ phone: "abc" }, { supplierName: "   " }, { supplierStatus: "active" }])(
    "returns 400 for %o",
    async (override) => {
      const res = await request(app)
        .post("/api/suppliers")
        .set("Authorization", tokenFor("admin"))
        .send({ ...newSupplier, ...override });

      expect(res.status).toBe(400);
      expect(db.supplier.create).not.toHaveBeenCalled();
    },
  );

  it("returns 400 when a supplied variant does not exist", async () => {
    db.productVariant.findUnique.mockResolvedValue(null);

    const res = await request(app)
      .post("/api/suppliers")
      .set("Authorization", tokenFor("admin"))
      .send({ ...newSupplier, products: [{ variantId: "99", supplierPrice: 1000 }] });

    expect(res.status).toBe(400);
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it.each(["owner", "kasir"])("does not let %s create a supplier", async (role) => {
    const res = await request(app)
      .post("/api/suppliers")
      .set("Authorization", tokenFor(role))
      .send(newSupplier);

    expect(res.status).toBe(403);
  });

  it("hides suppliers from cashiers", async () => {
    const res = await request(app).get("/api/suppliers").set("Authorization", tokenFor("kasir"));

    expect(res.status).toBe(403);
  });

  it("lists suppliers with pagination for the owner", async () => {
    db.supplier.count.mockResolvedValue(1);
    db.supplier.findMany.mockResolvedValue([supplier()]);

    const res = await request(app).get("/api/suppliers").set("Authorization", tokenFor("owner"));

    expect(res.status).toBe(200);
    expect(res.body.data.pagination).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
  });

  it("returns 404 for an unknown supplier", async () => {
    db.supplier.findUnique.mockResolvedValue(null);

    const res = await request(app).get("/api/suppliers/9").set("Authorization", tokenFor("admin"));

    expect(res.status).toBe(404);
  });

  it("audits detail and status changes separately", async () => {
    const res = await request(app)
      .patch("/api/suppliers/1")
      .set("Authorization", tokenFor("admin"))
      .send({ phone: "089999999999", status: "inactive" });

    expect(res.status).toBe(200);
    expect(auditActions()).toEqual(["supplier.update", "supplier.status_change"]);
  });

  it("writes nothing when the values are unchanged", async () => {
    const res = await request(app)
      .patch("/api/suppliers/1")
      .set("Authorization", tokenFor("admin"))
      .send({ phone: "081234567890", products: [] });

    expect(res.body.message).toBe("No changes");
    expect(db.supplier.update).not.toHaveBeenCalled();
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it("returns 409 when removing a product this supplier is primary for", async () => {
    db.supplierProduct.findMany.mockResolvedValue([link(true)]);

    const res = await request(app)
      .patch("/api/suppliers/1")
      .set("Authorization", tokenFor("admin"))
      .send({ products: [] });

    expect(res.status).toBe(409);
    expect(db.supplierProduct.deleteMany).not.toHaveBeenCalled();
  });

  it("updates the supplier price and audits it", async () => {
    db.supplierProduct.findMany.mockResolvedValue([link(true)]);

    const res = await request(app)
      .patch("/api/suppliers/1")
      .set("Authorization", tokenFor("admin"))
      .send({ products: [{ variantId: "5", supplierPrice: 2700 }] });

    expect(res.status).toBe(200);
    expect(db.supplierProduct.update).toHaveBeenCalledWith({
      where: { supplierProductId: 3n },
      data: { supplierPrice: 2700 },
    });
    expect(auditActions()).toEqual(["supplier.update"]);
  });

  it("never deletes a supplier", async () => {
    const res = await request(app)
      .delete("/api/suppliers/1")
      .set("Authorization", tokenFor("admin"));

    expect(res.status).toBe(403);
  });

  it("lists only active suppliers when filtering by status", async () => {
    db.supplier.count.mockResolvedValue(1);
    db.supplier.findMany.mockResolvedValue([supplier()]);

    const res = await request(app)
      .get("/api/suppliers?status=active&search=agen")
      .set("Authorization", tokenFor("admin"));

    expect(res.status).toBe(200);
    const where = expect.objectContaining({ supplierStatus: "active" });
    expect(db.supplier.count).toHaveBeenCalledWith({ where });
    expect(db.supplier.findMany).toHaveBeenCalledWith(expect.objectContaining({ where }));
  });

  it("deactivates a supplier, keeps its product links and audits the change", async () => {
    db.supplier.findUnique
      .mockResolvedValueOnce(supplier())
      .mockResolvedValue(supplier({ supplierStatus: "inactive" }));

    const res = await request(app)
      .patch("/api/suppliers/1/status")
      .set("Authorization", tokenFor("admin"))
      .send({ status: "inactive", reason: "Contract ended" });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe("Supplier deactivated");
    expect(db.supplier.update).toHaveBeenCalledWith({
      where: { supplierId: 1n },
      data: { supplierStatus: "inactive" },
    });
    expect(db.supplierProduct.deleteMany).not.toHaveBeenCalled();
    expect(auditActions()).toEqual(["supplier.status_change"]);
    const [[{ data }]] = db.auditLog.create.mock.calls;
    expect(data.reason).toBe("Contract ended");
    expect(JSON.stringify(data.beforeValue)).toContain("active");
    expect(JSON.stringify(data.afterValue)).toContain("inactive");
  });

  it("reactivates an inactive supplier", async () => {
    db.supplier.findUnique
      .mockResolvedValueOnce(supplier({ supplierStatus: "inactive" }))
      .mockResolvedValue(supplier());

    const res = await request(app)
      .patch("/api/suppliers/1/status")
      .set("Authorization", tokenFor("admin"))
      .send({ status: "active" });

    expect(res.body.message).toBe("Supplier activated");
    expect(auditActions()).toEqual(["supplier.status_change"]);
  });

  it("writes nothing when the status is already set", async () => {
    const res = await request(app)
      .patch("/api/suppliers/1/status")
      .set("Authorization", tokenFor("admin"))
      .send({ status: "active" });

    expect(res.body.message).toBe("No changes");
    expect(db.supplier.update).not.toHaveBeenCalled();
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it.each([{}, { status: "deleted" }, { status: "inactive", phone: "0812345678" }])(
    "returns 400 for status body %o",
    async (body) => {
      const res = await request(app)
        .patch("/api/suppliers/1/status")
        .set("Authorization", tokenFor("admin"))
        .send(body);

      expect(res.status).toBe(400);
      expect(db.supplier.update).not.toHaveBeenCalled();
    },
  );

  it("returns 404 when changing the status of an unknown supplier", async () => {
    db.supplier.findUnique.mockResolvedValue(null);

    const res = await request(app)
      .patch("/api/suppliers/9/status")
      .set("Authorization", tokenFor("admin"))
      .send({ status: "inactive" });

    expect(res.status).toBe(404);
  });

  it.each(["owner", "kasir"])("does not let %s change a supplier status", async (role) => {
    const res = await request(app)
      .patch("/api/suppliers/1/status")
      .set("Authorization", tokenFor(role))
      .send({ status: "inactive" });

    expect(res.status).toBe(403);
    expect(db.supplier.update).not.toHaveBeenCalled();
  });
});
