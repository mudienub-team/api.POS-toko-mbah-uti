import type { Prisma } from "@/generated/prisma/client.js";
import { lockVariant, RecordStatus } from "@/modules/products/index.js";
import { AppError } from "@/shared/utils/app-error.js";
import { PRIMARY_LINK_REMOVAL } from "../constants/errors.js";
import type { SuppliedProductInput } from "../schemas/supplier.schema.js";

type Tx = Prisma.TransactionClient;

const snapshot = (variantId: bigint | string, supplierPrice: { toString(): string }) => ({
  variantId: variantId.toString(),
  supplierPrice: supplierPrice.toString(),
});

async function assertVariantIsActive(tx: Tx, variantId: bigint, field: string) {
  const variant = await tx.productVariant.findUnique({ where: { variantId } });
  if (!variant || variant.variantStatus !== RecordStatus.ACTIVE) {
    throw new AppError(400, "Validation failed", {
      errors: [{ field, message: "variant does not exist or is inactive" }],
    });
  }
}

/**
 * Makes the supplier's product list equal to `items`. The primary flag is owned
 * by the variant endpoints, so it is never changed here and a primary link
 * cannot be removed.
 *
 * Returns the list before and after for the audit trail, or `null` if nothing
 * differs. The caller must already hold the supplier row lock.
 */
export async function syncSuppliedProducts(
  tx: Tx,
  supplierId: bigint,
  items: SuppliedProductInput[],
) {
  const linked = await tx.supplierProduct.findMany({ where: { supplierId } });

  // Lock the variants so a concurrent supplier change cannot move the primary
  // flag under us. Sorted order avoids deadlocks between two supplier updates.
  const variantIds = [
    ...new Set([...linked.map((l) => l.variantId), ...items.map((i) => BigInt(i.variantId))]),
  ].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const variantId of variantIds) {
    await lockVariant(tx, variantId);
  }

  const current = await tx.supplierProduct.findMany({
    where: { supplierId },
    orderBy: { variantId: "asc" },
  });
  const wanted = new Map(items.map((item) => [item.variantId, item.supplierPrice]));

  const removed = current.filter((link) => !wanted.has(link.variantId.toString()));
  if (removed.some((link) => link.isPrimary)) {
    throw new AppError(409, PRIMARY_LINK_REMOVAL);
  }

  const repriced = current.filter((link) => {
    const price = wanted.get(link.variantId.toString());
    return price !== undefined && !link.supplierPrice.equals(price);
  });
  const known = new Set(current.map((link) => link.variantId.toString()));
  const added = items.filter((item) => !known.has(item.variantId));

  if (removed.length === 0 && repriced.length === 0 && added.length === 0) {
    return null;
  }

  for (const [index, item] of items.entries()) {
    if (!known.has(item.variantId)) {
      await assertVariantIsActive(tx, BigInt(item.variantId), `products.${index}.variantId`);
    }
  }

  if (removed.length > 0) {
    await tx.supplierProduct.deleteMany({
      where: { supplierProductId: { in: removed.map((l) => l.supplierProductId) } },
    });
  }
  for (const link of repriced) {
    await tx.supplierProduct.update({
      where: { supplierProductId: link.supplierProductId },
      data: { supplierPrice: wanted.get(link.variantId.toString()) },
    });
  }
  for (const item of added) {
    await tx.supplierProduct.create({
      data: {
        supplierId,
        variantId: BigInt(item.variantId),
        supplierPrice: item.supplierPrice,
        isPrimary: false,
      },
    });
  }

  return {
    before: current.map((link) => snapshot(link.variantId, link.supplierPrice)),
    after: items.map((item) => snapshot(item.variantId, item.supplierPrice)),
  };
}
