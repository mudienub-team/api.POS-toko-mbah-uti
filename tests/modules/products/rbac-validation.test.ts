import { describe, expect, it, vi } from "vitest";
import { createVariantSchema, updateVariantSchema } from "@/modules/products/index.js";
import { ACCESS_MATRIX } from "@/shared/constants/permissions.js";
import { UserRole } from "@/shared/constants/roles.js";

// The products module reaches the database config on import; mock it so no
// database or generated Prisma client is needed.
vi.mock("@/config/database.js", () => ({ prisma: {}, isDatabaseHealthy: vi.fn() }));

const variant = {
  variantName: "Pcs",
  unit: "pcs",
  unitConversion: 1,
  purchasePrice: 0,
  sellingPrice: 1000,
  minimumStock: 0,
  supplierId: "1",
};

describe("product access rules", () => {
  it("lets only the owner review price changes", () => {
    expect(ACCESS_MATRIX["price-requests:review"]).toEqual([UserRole.OWNER]);
  });

  it("gives cashiers read access only and nobody hard delete", () => {
    expect(ACCESS_MATRIX["products:read"]).toContain(UserRole.KASIR);
    expect(ACCESS_MATRIX["products:create"]).not.toContain(UserRole.KASIR);
    expect(ACCESS_MATRIX["products:delete"]).toEqual([]);
  });
});

describe("variant validation", () => {
  it("accepts the lower boundaries", () => {
    expect(createVariantSchema.safeParse(variant).success).toBe(true);
  });

  it.each([
    { purchasePrice: -1 },
    { sellingPrice: 0 },
    { unitConversion: 0 },
    { minimumStock: -1 },
    { sellingPrice: "1000" },
    { purchasePrice: 1.005 },
  ])("rejects %o", (override) => {
    expect(createVariantSchema.safeParse({ ...variant, ...override }).success).toBe(false);
  });

  it("does not allow changing the selling price directly", () => {
    expect(updateVariantSchema.safeParse({ sellingPrice: 2000 }).success).toBe(false);
  });
});
