import type { Prisma, Supplier } from "@/generated/prisma/client.js";

export const supplierInclude = {
  supplierProducts: {
    orderBy: { variantId: "asc" },
    include: { variant: { include: { product: true } } },
  },
} satisfies Prisma.SupplierInclude;

export type SupplierWithProducts = Prisma.SupplierGetPayload<{ include: typeof supplierInclude }>;

/** The supplier's own columns, shared by responses and audit entries. */
export function toSupplierDto(supplier: Supplier) {
  return {
    supplierId: supplier.supplierId.toString(),
    supplierName: supplier.supplierName,
    supplierType: supplier.supplierType,
    contact: supplier.contact,
    phone: supplier.phone,
    address: supplier.address,
    deliveryTime: supplier.deliveryTime,
    returnPolicy: supplier.returnPolicy,
    status: supplier.supplierStatus,
  };
}

export function toSupplierDetailDto(supplier: SupplierWithProducts) {
  return {
    ...toSupplierDto(supplier),
    products: supplier.supplierProducts.map((link) => ({
      productId: link.variant.productId.toString(),
      productName: link.variant.product.productName,
      variantId: link.variantId.toString(),
      variantName: link.variant.variantName,
      unit: link.variant.unit,
      supplierPrice: link.supplierPrice.toString(),
      isPrimary: link.isPrimary,
    })),
  };
}
