import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  productVariant: { findFirst: vi.fn(), findMany: vi.fn() },
  barcode: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
  auditLog: { create: vi.fn() },
  userSession: { findUnique: vi.fn(), update: vi.fn() },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));

vi.mock("@/config/database.js", () => ({ isDatabaseHealthy: vi.fn(), prisma: db }));

import app from "@/app.js";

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

const GENERATE = "/api/products/1/variants/5/barcodes/generate";
const LABELS = "/api/products/barcode-labels";

const row = (barcodeValue: string, barcodeSource = "internal") => ({
  barcodeId: 9n,
  variantId: 5n,
  barcodeValue,
  barcodeSource,
});

const variant = (barcodes: ReturnType<typeof row>[]) => ({
  variantId: 5n,
  variantName: "350 ml",
  sellingPrice: 12500,
  product: { productName: "Teh <Manis> & Segar" },
  barcodes,
});

const post = (url: string, body: object = {}, role = "admin") =>
  request(app).post(url).set("Authorization", tokenFor(role)).send(body);

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
  db.productVariant.findFirst.mockResolvedValue({ variantId: 5n });
  db.barcode.findMany.mockResolvedValue([]);
  db.barcode.create.mockImplementation(({ data }) => ({ barcodeId: 9n, ...data }));
  db.$queryRaw.mockResolvedValue([{ value: 1n }]);
});

describe("internal barcode generation", () => {
  it("saves a valid EAN-13 and audits it", async () => {
    const response = await post(GENERATE);

    expect(response.status).toBe(201);
    expect(response.body.data.barcode.barcodeValue).toBe("2900000000018");
    expect(db.auditLog.create.mock.calls[0]![0].data.actionType).toBe("barcode.generate");
  });

  it("skips a number that is already registered", async () => {
    db.$queryRaw
      .mockResolvedValueOnce([]) // variant lock
      .mockResolvedValueOnce([{ value: 1n }])
      .mockResolvedValueOnce([{ value: 2n }]);
    db.barcode.findUnique.mockResolvedValueOnce(row("2900000000018", "factory"));

    const response = await post(GENERATE);

    expect(response.body.data.barcode.barcodeValue).toBe("2900000000025");
  });

  it("returns the existing internal code without writing", async () => {
    db.barcode.findMany.mockResolvedValue([row("2900000000018")]);

    const response = await post(GENERATE);

    expect(response.status).toBe(200);
    expect(db.barcode.create).not.toHaveBeenCalled();
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it("returns 409 when the variant has a factory barcode", async () => {
    db.barcode.findMany.mockResolvedValue([row("8991234567890", "factory")]);

    expect((await post(GENERATE)).status).toBe(409);
  });

  it("forbids cashiers", async () => {
    expect((await post(GENERATE, {}, "kasir")).status).toBe(403);
  });
});

describe("label payload", () => {
  const body = { items: [{ variantId: "5", copies: 3 }] };

  it("returns an escaped, millimetre-sized SVG with copies and price", async () => {
    db.productVariant.findMany.mockResolvedValue([variant([row("2900000000018")])]);

    const response = await post(LABELS, body);
    const [label] = response.body.data.labels;

    expect(response.status).toBe(200);
    expect(label).toMatchObject({ symbology: "ean13", copies: 3 });
    expect(label.svg).toContain('width="40mm" height="30mm"');
    expect(label.svg).toContain("&lt;Manis&gt; &amp;");
    expect(label.svg).toContain("Rp 12.500");
  });

  it.each([
    ["96385074", "ean8"],
    ["036000291452", "upca"],
    ["AB-12", "code128"],
    ["8991234567890", "code128"],
  ])("renders %s as %s", async (value, symbology) => {
    db.productVariant.findMany.mockResolvedValue([variant([row(value)])]);

    const response = await post(LABELS, body);

    expect(response.body.data.labels[0].symbology).toBe(symbology);
  });

  it("returns 400 for a variant without a barcode", async () => {
    db.productVariant.findMany.mockResolvedValue([variant([])]);

    expect((await post(LABELS, body)).status).toBe(400);
  });

  it("returns 422 when the code cannot fit the label", async () => {
    db.productVariant.findMany.mockResolvedValue([variant([row("A".repeat(40))])]);

    expect((await post(LABELS, body)).status).toBe(422);
  });

  it("rejects more than 1000 copies in total", async () => {
    const items = Array.from({ length: 3 }, () => ({ variantId: "5", copies: 400 }));

    expect((await post(LABELS, { items })).status).toBe(400);
  });
});
