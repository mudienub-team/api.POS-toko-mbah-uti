import type { Prisma } from "@/generated/prisma/client.js";
import { RecordStatus } from "../constants/statuses.js";

/**
 * What a sale or cashier query may see. Every such query must use these filters:
 * products are only soft-disabled, so inactive rows stay in the database for
 * old transactions to reference. Never apply them when reading history.
 */
export const SELLABLE_PRODUCT_WHERE = {
  productStatus: RecordStatus.ACTIVE,
} satisfies Prisma.ProductWhereInput;

/** A variant is sellable only while both it and its product are active. */
export const SELLABLE_VARIANT_WHERE = {
  variantStatus: RecordStatus.ACTIVE,
  product: SELLABLE_PRODUCT_WHERE,
} satisfies Prisma.ProductVariantWhereInput;
