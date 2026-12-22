import type { Prisma } from "@/generated/prisma/client.js";

// Row locks held until commit, so the "before" values written to the audit log
// cannot be changed by a concurrent request.
export const lockProduct = (tx: Prisma.TransactionClient, productId: bigint) =>
  tx.$queryRaw`SELECT 1 FROM "product" WHERE "product_id" = ${productId} FOR UPDATE`;

export const lockVariant = (tx: Prisma.TransactionClient, variantId: bigint) =>
  tx.$queryRaw`SELECT 1 FROM "product_variant" WHERE "variant_id" = ${variantId} FOR UPDATE`;
