import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

// One mock object serves as both the Prisma client and the transaction client,
// so no test ever connects to a real database.
const db = vi.hoisted(() => {
  const model = () => ({
    count: vi.fn(),
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    findUniqueOrThrow: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  });
  return {
    product: model(),
    productVariant: model(),
    category: model(),
    brand: model(),
    supplier: model(),
    supplierProduct: model(),
    priceChangeRequest: model(),
    auditLog: model(),
    userSession: model(),
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
});

vi.mock("@/config/database.js", () => ({ isDatabaseHealthy: vi.fn(), prisma: db }));

import app from "@/app.js";

// Stands in for Prisma.Decimal: CI runs the tests without a generated Prisma client.
class FakeDecimal {
  constructor(private readonly value: number) {}
  equals(other: number) {
    return this.value === other;
  }
  toString() {
    return String(this.value);
  }
  toJSON() {
    return this.toString();
  }
}

const decimal = (value: number) => new FakeDecimal(value);

const variant = (overrides: Record<string, unknown> = {}) => ({
  variantId: 5n,
  productId: 1n,
  variantName: "Pcs",
  unit: "pcs",
  unitConversion: decimal(1),
  purchasePrice: decimal(2500),
  sellingPrice: decimal(3000),
  stockQuantity: decimal(0),
  minimumStock: decimal(10),
  variantStatus: "active",
  supplierProducts: [{ supplierId: 1n, supplier: { supplierName: "Agen A" } }],
  ...overrides,
});

const product = (overrides: Record<string, unknown> = {}) => ({
  productId: 1n,
  productName: "Indomie Goreng",
  productStatus: "active",
  categoryId: 1n,
  brandId: 1n,
  category: { categoryId: 1n, categoryName: "Makanan" },
  brand: { brandId: 1n, brandName: "Indofood" },
  variants: [variant()],
  ...overrides,
});

const priceRequest = (overrides: Record<string, unknown> = {}) => ({
  requestId: 9n,
  variantId: 5n,
  currentPrice: decimal(3000),
  proposedPrice: decimal(3500),
  reason: "Supplier price went up",
  status: "PENDING",
  requestedById: 7n,
  requestedAt: new Date("2026-12-22T00:00:00Z"),
  reviewedById: null,
  reviewedAt: null,
  rejectionReason: null,
  ...overrides,
});

const newVariant = {
  variantName: "Dus",
  unit: "dus",
  unitConversion: 40,
  purchasePrice: 95000,
  sellingPrice: 110000,
  minimumStock: 2,
  supplierId: "1",
};

function loginAs(role: string) {
  db.userSession.findUnique.mockResolvedValue({
    userId: 7n,
    sessionStatus: "active",
    startedAt: new Date(Date.now() - 600_000),
    lastActivityAt: new Date(),
    endedAt: null,
    user: { username: "actor", role, accountStatus: "active" },
  });
}

function send(method: "get" | "post" | "patch" | "delete", path: string, body?: object) {
  const token = jwt.sign({ sub: "7", sid: "11" }, process.env.JWT_SECRET!, { expiresIn: "1h" });
  const req = request(app)[method](`/api${path}`).set("Authorization", `Bearer ${token}`);
  return body ? req.send(body) : req;
}

const auditActions = () => db.auditLog.create.mock.calls.map(([arg]) => arg.data.actionType);

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  db.category.findUnique.mockResolvedValue({ categoryId: 1n });
  db.brand.findUnique.mockResolvedValue({ brandId: 1n });
  db.supplier.findUnique.mockResolvedValue({ supplierId: 1n, supplierStatus: "active" });
  db.product.findUnique.mockResolvedValue(product());
  db.product.create.mockResolvedValue(product());
  db.product.findMany.mockResolvedValue([product()]);
  db.product.count.mockResolvedValue(1);
  db.productVariant.create.mockResolvedValue(variant());
  db.productVariant.update.mockResolvedValue(variant({ purchasePrice: decimal(2600) }));
  db.productVariant.findUnique.mockResolvedValue(variant());
  db.productVariant.findUniqueOrThrow.mockResolvedValue(variant());
  db.priceChangeRequest.create.mockResolvedValue(priceRequest());
  db.priceChangeRequest.findUnique.mockResolvedValue(priceRequest());
  db.priceChangeRequest.updateMany.mockResolvedValue({ count: 1 });
});

describe("product endpoints", () => {
  it("returns 401 without a token", async () => {
    expect((await request(app).get("/api/products")).status).toBe(401);
  });

  it("creates a product with its variant and audit entries", async () => {
    loginAs("admin");

    const res = await send("post", "/products", {
      productName: "Indomie Goreng",
      categoryId: "1",
      brandId: "1",
      variants: [newVariant],
    });

    expect(res.status).toBe(201);
    expect(auditActions()).toEqual(["product.create", "variant.create"]);
  });

  it("rejects an unknown category", async () => {
    loginAs("admin");
    db.category.findUnique.mockResolvedValue(null);

    const res = await send("post", "/products", {
      productName: "X",
      categoryId: "99",
      brandId: "1",
      variants: [newVariant],
    });

    expect(res.status).toBe(400);
    expect(db.product.create).not.toHaveBeenCalled();
  });

  it("hides cost and supplier data from cashiers and forces active status", async () => {
    loginAs("kasir");

    const res = await send("get", "/products?status=inactive&search=indo");

    expect(res.status).toBe(200);
    expect(res.body.data.products[0].variants[0]).not.toHaveProperty("purchasePrice");
    expect(res.body.data.products[0].variants[0]).not.toHaveProperty("primarySupplier");
    expect(db.product.findMany.mock.calls[0]![0].where.productStatus).toBe("active");
  });

  it.each([
    ["post", "/products"],
    ["patch", "/products/1"],
    ["delete", "/products/1"],
    ["patch", "/price-change-requests/9/approve"],
  ] as const)("returns 403 for a cashier on %s %s", async (method, path) => {
    loginAs("kasir");

    expect((await send(method, path, {})).status).toBe(403);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("logs before and after values when the purchase price changes", async () => {
    loginAs("admin");

    const res = await send("patch", "/products/1/variants/5", { purchasePrice: 2600 });

    expect(res.status).toBe(200);
    expect(auditActions()).toEqual(["variant.update", "price.change"]);
    const { beforeValue, afterValue } = db.auditLog.create.mock.calls[1]![0].data;
    expect(JSON.parse(beforeValue).purchasePrice).toBe("2500");
    expect(JSON.parse(afterValue).purchasePrice).toBe("2600");
  });
});

describe("price change approval", () => {
  const submission = { variantId: "5", sellingPrice: 3500, reason: "Supplier price went up" };

  it("stores a pending request without touching the active price", async () => {
    loginAs("admin");

    const res = await send("post", "/price-change-requests", submission);

    expect(res.status).toBe(202);
    expect(res.body.data.request.status).toBe("PENDING");
    expect(db.productVariant.update).not.toHaveBeenCalled();
    expect(auditActions()).toEqual(["price.change_request"]);
  });

  it("returns 409 when a request is already pending", async () => {
    loginAs("admin");
    db.priceChangeRequest.findFirst.mockResolvedValue(priceRequest());

    expect((await send("post", "/price-change-requests", submission)).status).toBe(409);
    expect(db.priceChangeRequest.create).not.toHaveBeenCalled();
  });

  it("returns 409 when the database rejects a duplicate pending request", async () => {
    loginAs("admin");
    db.priceChangeRequest.create.mockRejectedValue({ code: "P2002" });

    expect((await send("post", "/price-change-requests", submission)).status).toBe(409);
  });

  it("returns 403 when an admin tries to approve", async () => {
    loginAs("admin");

    expect((await send("patch", "/price-change-requests/9/approve", {})).status).toBe(403);
  });

  it("applies the new price when the owner approves", async () => {
    loginAs("owner");
    db.priceChangeRequest.findUniqueOrThrow.mockResolvedValue(priceRequest({ status: "APPROVED" }));

    const res = await send("patch", "/price-change-requests/9/approve", {});

    expect(res.status).toBe(200);
    expect(db.productVariant.update).toHaveBeenCalledWith({
      where: { variantId: 5n },
      data: { sellingPrice: decimal(3500) },
    });
    expect(auditActions()).toEqual(["price.change"]);
  });

  it("returns 409 when the request was already reviewed", async () => {
    loginAs("owner");
    db.priceChangeRequest.updateMany.mockResolvedValue({ count: 0 });

    expect((await send("patch", "/price-change-requests/9/approve", {})).status).toBe(409);
    expect(db.productVariant.update).not.toHaveBeenCalled();
  });

  it("requires a rejection reason", async () => {
    loginAs("owner");

    expect((await send("patch", "/price-change-requests/9/reject", {})).status).toBe(400);
  });

  it("rejects a request without changing the price", async () => {
    loginAs("owner");
    db.priceChangeRequest.findUniqueOrThrow.mockResolvedValue(priceRequest({ status: "REJECTED" }));

    const res = await send("patch", "/price-change-requests/9/reject", {
      rejectionReason: "Too expensive",
    });

    expect(res.status).toBe(200);
    expect(db.productVariant.update).not.toHaveBeenCalled();
    expect(auditActions()).toEqual(["price.change_reject"]);
  });
});

describe("product soft disable", () => {
  const body = { status: "inactive", reason: "Discontinued" };

  it("changes only the status and records it in the audit log", async () => {
    loginAs("admin");

    const res = await send("patch", "/products/1/status", body);

    expect(res.status).toBe(200);
    // Variants are left untouched, so old transactions keep their references.
    expect(db.product.update).toHaveBeenCalledWith({
      where: { productId: 1n },
      data: { productStatus: "inactive" },
    });
    expect(db.productVariant.update).not.toHaveBeenCalled();
    expect(auditActions()).toEqual(["product.status_change"]);
  });

  it.each(["owner", "kasir"] as const)("returns 403 when %s changes the status", async (role) => {
    loginAs(role);

    expect((await send("patch", "/products/1/status", body)).status).toBe(403);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("returns 404 when a cashier opens an inactive product", async () => {
    loginAs("kasir");
    db.product.findUnique.mockResolvedValue(product({ productStatus: "inactive" }));

    expect((await send("get", "/products/1")).status).toBe(404);
  });
});
