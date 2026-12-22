import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

// One mock object serves as both the Prisma client and the transaction client.
const db = vi.hoisted(() => {
  const model = () => ({
    count: vi.fn(),
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    aggregate: vi.fn(),
  });
  return {
    product: model(),
    productVariant: model(),
    productBatch: model(),
    auditLog: model(),
    userSession: model(),
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
});

vi.mock("@/config/database.js", () => ({ isDatabaseHealthy: vi.fn(), prisma: db }));

import app from "@/app.js";

const decimal = (value: number) => ({
  equals: (other: number | { toString(): string }) => value === Number(other.toString()),
  toString: () => String(value),
  toJSON: () => String(value),
});

const variant = (isBatchTracked = true, stock = 0) => ({
  variantId: 5n,
  productId: 1n,
  stockQuantity: decimal(stock),
  product: { isBatchTracked },
});

const batch = (overrides: Record<string, unknown> = {}) => ({
  batchId: 3n,
  variantId: 5n,
  batchNumber: "LOT-1",
  quantity: decimal(12),
  expirationDate: new Date("2000-01-02"),
  batchStatus: "active",
  ...overrides,
});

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

const BASE = "/api/products/1/variants/5/batches";
const body = { batchNumber: "LOT-1", quantity: 12, expirationDate: "2027-05-31" };

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
});

describe("batch access rules", () => {
  it.each(["owner", "kasir"])("forbids every write for %s", async (role) => {
    const token = tokenFor(role);
    const responses = await Promise.all([
      request(app).post(BASE).set("Authorization", token).send(body),
      request(app).patch(`${BASE}/3`).set("Authorization", token).send({ quantity: 1 }),
      request(app).put(`${BASE}/3`).set("Authorization", token).send(body),
      request(app).delete(BASE).set("Authorization", token),
      request(app)
        .patch("/api/products/1/batch-tracking")
        .set("Authorization", token)
        .send({ isBatchTracked: true }),
    ]);

    expect(responses.map((r) => r.status)).toEqual([403, 403, 403, 403, 403]);
  });

  it("forbids permanent delete even for admin", async () => {
    const response = await request(app).delete(`${BASE}/3`).set("Authorization", tokenFor("admin"));

    expect(response.status).toBe(403);
  });

  it("limits cashiers to active records whatever they ask for", async () => {
    db.productVariant.findFirst.mockResolvedValue(variant(true, 12));
    db.productBatch.count.mockResolvedValue(1);
    db.productBatch.findMany.mockResolvedValue([batch()]);

    const response = await request(app)
      .get(`${BASE}?status=inactive`)
      .set("Authorization", tokenFor("kasir"));

    expect(response.status).toBe(200);
    expect(response.body.data.batches[0]).toMatchObject({ isExpired: true });
    expect(db.productBatch.findMany.mock.calls[0]![0].where.batchStatus).toBe("active");
    expect(db.productVariant.findFirst.mock.calls[0]![0].where.variantStatus).toBe("active");
  });
});

describe("batch writes", () => {
  it.each(["31-05-2027", "2027-02-30", "2027-13-01", "1999-12-31", ""])(
    "rejects expiration date %o",
    async (expirationDate) => {
      const response = await request(app)
        .post(BASE)
        .set("Authorization", tokenFor("admin"))
        .send({ ...body, expirationDate });

      expect(response.status).toBe(400);
      expect(db.productBatch.create).not.toHaveBeenCalled();
    },
  );

  it("creates a batch, syncs variant stock and writes the audit trail", async () => {
    db.productVariant.findFirst.mockResolvedValue(variant());
    db.productBatch.create.mockResolvedValue(batch());
    db.productBatch.aggregate.mockResolvedValue({ _sum: { quantity: decimal(12) } });
    db.productVariant.update.mockResolvedValue({ stockQuantity: decimal(12) });

    const response = await request(app)
      .post(BASE)
      .set("Authorization", tokenFor("admin"))
      .send(body);

    expect(response.status).toBe(201);
    expect(response.body.data.stockQuantity).toBe("12");
    expect(db.productVariant.update.mock.calls[0]![0].data.stockQuantity.toString()).toBe("12");
    expect(db.auditLog.create.mock.calls.map((c) => c[0].data.actionType)).toEqual([
      "batch.create",
      "stock.adjustment",
    ]);
  });

  it("returns 409 when the product is not batch tracked", async () => {
    db.productVariant.findFirst.mockResolvedValue(variant(false));

    const response = await request(app)
      .post(BASE)
      .set("Authorization", tokenFor("admin"))
      .send(body);

    expect(response.status).toBe(409);
  });

  it("returns 409 for a duplicate batch number", async () => {
    db.productVariant.findFirst.mockResolvedValue(variant());
    db.productBatch.findFirst.mockResolvedValue(batch());

    const response = await request(app)
      .post(BASE)
      .set("Authorization", tokenFor("admin"))
      .send(body);

    expect(response.status).toBe(409);
  });

  it("refuses to enable tracking while stock has no matching batches", async () => {
    db.product.findUnique.mockResolvedValue({
      isBatchTracked: false,
      variants: [{ variantId: 5n, stockQuantity: decimal(4) }],
    });
    db.productBatch.aggregate.mockResolvedValue({ _sum: { quantity: null } });

    const response = await request(app)
      .patch("/api/products/1/batch-tracking")
      .set("Authorization", tokenFor("admin"))
      .send({ isBatchTracked: true });

    expect(response.status).toBe(409);
    expect(response.body.data).toEqual({ variantIds: ["5"] });
  });
});
