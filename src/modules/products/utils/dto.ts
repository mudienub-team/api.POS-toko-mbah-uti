import type { Barcode, Prisma, PriceChangeRequest, ProductBatch, ProductVariant } from "@/generated/prisma/client.js";

export const productInclude = {
  category: true,
  brand: true,
  variants: {
    orderBy: { variantId: "asc" },
    include: { supplierProducts: { where: { isPrimary: true }, include: { supplier: true } } },
  },
} satisfies Prisma.ProductInclude;

export type ProductWithRelations = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

/** Flat snapshot of a variant's own columns, used for audit entries. */
export function variantSnapshot(variant: ProductVariant, supplierId: bigint | null) {
  return {
    productId: variant.productId.toString(),
    variantId: variant.variantId.toString(),
    variantName: variant.variantName,
    unit: variant.unit,
    unitConversion: variant.unitConversion.toString(),
    purchasePrice: variant.purchasePrice.toString(),
    sellingPrice: variant.sellingPrice.toString(),
    minimumStock: variant.minimumStock.toString(),
    status: variant.variantStatus,
    supplierId: supplierId?.toString() ?? null,
  };
}

/**
 * `forCashier` removes every cost figure and supplier detail, and hides
 * inactive variants. Fields are picked explicitly so new columns never leak.
 */
export function toProductDto(product: ProductWithRelations, forCashier: boolean) {
  const variants = product.variants.filter((v) => !forCashier || v.variantStatus === "active");

  return {
    productId: product.productId.toString(),
    productName: product.productName,
    status: product.productStatus,
    isBatchTracked: product.isBatchTracked,
    category: {
      categoryId: product.category.categoryId.toString(),
      categoryName: product.category.categoryName,
    },
    brand: { brandId: product.brand.brandId.toString(), brandName: product.brand.brandName },
    variants: variants.map((v) => {
      const primary = v.supplierProducts[0];
      return {
        variantId: v.variantId.toString(),
        variantName: v.variantName,
        unit: v.unit,
        unitConversion: v.unitConversion.toString(),
        sellingPrice: v.sellingPrice.toString(),
        stockQuantity: v.stockQuantity.toString(),
        minimumStock: v.minimumStock.toString(),
        status: v.variantStatus,
        ...(forCashier
          ? {}
          : {
              purchasePrice: v.purchasePrice.toString(),
              primarySupplier: primary
                ? {
                    supplierId: primary.supplierId.toString(),
                    supplierName: primary.supplier.supplierName,
                  }
                : null,
            }),
      };
    }),
  };
}

export function toPriceRequestDto(request: PriceChangeRequest) {
  return {
    requestId: request.requestId.toString(),
    variantId: request.variantId.toString(),
    currentPrice: request.currentPrice.toString(),
    proposedPrice: request.proposedPrice.toString(),
    reason: request.reason,
    status: request.status,
    requestedBy: request.requestedById.toString(),
    requestedAt: request.requestedAt.toISOString(),
    reviewedBy: request.reviewedById?.toString() ?? null,
    reviewedAt: request.reviewedAt?.toISOString() ?? null,
    rejectionReason: request.rejectionReason,
  };
}

/** Calendar date (YYYY-MM-DD) in the store's timezone. */
const storeToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());

/** A batch is still sellable on its expiration date and expired the day after. */
export function toBatchDto(batch: ProductBatch) {
  const expirationDate = batch.expirationDate?.toISOString().slice(0, 10) ?? null;

  return {
    batchId: batch.batchId.toString(),
    variantId: batch.variantId.toString(),
    batchNumber: batch.batchNumber,
    quantity: batch.quantity.toString(),
    expirationDate,
    isExpired: expirationDate !== null && expirationDate < storeToday(),
    status: batch.batchStatus,
  };
}

export function toBarcodeDto(barcode: Barcode) {
  return {
    barcodeId: barcode.barcodeId.toString(),
    variantId: barcode.variantId.toString(),
    barcodeValue: barcode.barcodeValue,
    barcodeSource: barcode.barcodeSource,
  };
}
