import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

// One mock object serves as both the Prisma client and the transaction client.
const db = vi.hoisted(() => {
  const model = () => ({
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  });
  return {
    product: model(),
    productVariant: model(),
    barcode: model(),
    auditLog: model(),
    userSession: model(),
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
});

vi.mock("@/config/database.js", () => ({ isDatabaseHealthy: vi.fn(), prisma: db }));

import app from "@/app.js";

const barcode = (overrides: Record<string, unknown> = {}) => ({
  barcodeId: 9n,
  variantId: 5n,
  barcodeValue: "8991234567890",
  barcodeSource: "factory",
  ...overrides,
});

const product = {
  productId: 1n,
  productName: "Teh",
  productStatus: "active",
  isBatchTracked: false,
  category: { categoryId: 1n, categoryName: "Minuman" },
  brand: { brandId: 1n, brandName: "Sosro" },
  variants: [
    {
      variantId: 5n,
      variantName: "350 ml",
      unit: "botol",
      unitConversion: 1,
      purchasePrice: 3000,
      sellingPrice: 4000,
      stockQuantity: 10,
      minimumStock: 1,
      variantStatus: "active",
      supplierProducts: [],
    },
  ],
};

const tokenFor = (role: string) => {
  db.userSession.findUnique.mockResolvedValue({
    userId: 7n,
    sessionStatus: "active",
    startedAt: new Date(),
    lastActivityAt: new Date(),
    endedAt: null,
    user: { username: role, role, accountStatus: "active" },
  });
  return `Bearer ${jwt.sign({ sub: "7", sid: "1", role }, process.env.JWT_SECRET!)}`;
};

const BASE = "/api/products/1/variants/5/barcodes";
const LOOKUP = "/api/products/barcode/8991234567890";
const body = { barcodeValue: "8991234567890" };

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
  db.productVariant.findFirst.mockResolvedValue({ variantId: 5n });
});

describe("barcode access rules", () => {
  it.each(["owner", "kasir"])("forbids every write for %s", async (role) => {
    const token = tokenFor(role);
    const responses = await Promise.all([
      request(app).post(BASE).set("Authorization", token).send(body),
      request(app).put(`${BASE}/9`).set("Authorization", token).send(body),
      request(app).patch(`${BASE}/9`).set("Authorization", token).send(body),
      request(app).delete(`${BASE}/9`).set("Authorization", token),
    ]);

    expect(responses.map((r) => r.status)).toEqual([403, 403, 403, 403]);
  });

  it("forbids permanent delete even for admin", async () => {
    const response = await request(app).delete(`${BASE}/9`).set("Authorization", tokenFor("admin"));

    expect(response.status).toBe(403);
  });
});

describe("barcode lookup", () => {
  beforeEach(() => {
    db.barcode.findUnique.mockResolvedValue({ ...barcode(), variant: { productId: 1n } });
    db.product.findUnique.mockResolvedValue(product);
  });

  it("limits cashiers to sellable variants and hides the purchase price", async () => {
    const response = await request(app).get(LOOKUP).set("Authorization", tokenFor("kasir"));

    expect(response.status).toBe(200);
    expect(response.body.data.variant.variantId).toBe("5");
    expect(response.body.data.variant).not.toHaveProperty("purchasePrice");
    expect(db.barcode.findUnique.mock.calls[0]![0].where.variant).toEqual({
      variantStatus: "active",
      product: { productStatus: "active" },
    });
  });

  it.each(["owner", "admin"])("shows the purchase price to %s", async (role) => {
    const response = await request(app).get(LOOKUP).set("Authorization", tokenFor(role));

    expect(response.body.data.variant.purchasePrice).toBe("3000");
    expect(db.barcode.findUnique.mock.calls[0]![0].where).not.toHaveProperty("variant");
  });

  it("returns 404 for an unknown barcode", async () => {
    db.barcode.findUnique.mockResolvedValue(null);

    const response = await request(app).get(LOOKUP).set("Authorization", tokenFor("kasir"));

    expect(response.status).toBe(404);
  });
});

describe("barcode writes", () => {
  it("creates a barcode and writes the audit trail", async () => {
    db.barcode.create.mockResolvedValue(barcode());

    const response = await request(app)
      .post(BASE)
      .set("Authorization", tokenFor("admin"))
      .send(body);

    expect(response.status).toBe(201);
    expect(db.auditLog.create.mock.calls[0]![0].data.actionType).toBe("barcode.create");
  });

  it.each(["post", "patch"] as const)("returns 409 for a duplicate on %s", async (method) => {
    const duplicate = Object.assign(new Error("duplicate"), { code: "P2002" });
    db.barcode.create.mockRejectedValue(duplicate);
    db.barcode.findFirst.mockResolvedValue(barcode({ barcodeValue: "OLD" }));
    db.barcode.update.mockRejectedValue(duplicate);

    const response = await request(app)
      [method](method === "post" ? BASE : `${BASE}/9`)
      .set("Authorization", tokenFor("admin"))
      .send(body);

    expect(response.status).toBe(409);
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it("clears the source on PUT when it is omitted", async () => {
    db.barcode.findFirst.mockResolvedValue(barcode());
    db.barcode.update.mockResolvedValue(barcode({ barcodeSource: null }));

    const response = await request(app)
      .put(`${BASE}/9`)
      .set("Authorization", tokenFor("admin"))
      .send(body);

    expect(response.status).toBe(200);
    expect(db.barcode.update.mock.calls[0]![0].data.barcodeSource).toBeNull();
  });

  it("does not audit an update that changes nothing", async () => {
    db.barcode.findFirst.mockResolvedValue(barcode());

    const response = await request(app)
      .patch(`${BASE}/9`)
      .set("Authorization", tokenFor("admin"))
      .send(body);

    expect(response.body.data.changed).toBe(false);
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it.each(["", "  ", "89 91", "8991\u200b", "x".repeat(65)])(
    "rejects barcode value %o",
    async (barcodeValue) => {
      const response = await request(app)
        .post(BASE)
        .set("Authorization", tokenFor("admin"))
        .send({ barcodeValue });

      expect(response.status).toBe(400);
      expect(db.barcode.create).not.toHaveBeenCalled();
    },
  );
});
