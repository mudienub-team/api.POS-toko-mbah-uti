import { z } from "zod";
import { auditReasonSchema } from "@/modules/audit/index.js";
import { RecordStatus } from "@/modules/products/index.js";
import { decimal, idField, paginationFields, text } from "@/shared/schemas/fields.js";

const MAX_PRICE = 1_000_000_000_000;
const MAX_SUPPLIED_PRODUCTS = 200;

const phone = text(20).regex(/^\+?[0-9][0-9 ()-]{5,19}$/, "must be a valid phone number");

/** Optional free-text term; `null` clears the stored value. */
const term = text(500).nullable();

const suppliedProduct = z.strictObject({
  variantId: idField,
  supplierPrice: decimal(2, MAX_PRICE).min(0, "must be >= 0"),
});

const suppliedProducts = z
  .array(suppliedProduct)
  .max(MAX_SUPPLIED_PRODUCTS)
  .refine(
    (list) => new Set(list.map((item) => item.variantId)).size === list.length,
    "each variant may only appear once",
  );

const supplierFields = {
  supplierName: text(200),
  supplierType: text(50),
  contact: text(150),
  phone,
  address: text(500),
};

export const createSupplierSchema = z.strictObject({
  ...supplierFields,
  deliveryTime: term.optional(),
  returnPolicy: term.optional(),
  // May be empty: creating a product requires an existing supplier.
  products: suppliedProducts.default([]),
});

/** PUT: every attribute must be sent, so nothing is cleared by accident. */
export const replaceSupplierSchema = z.strictObject({
  ...supplierFields,
  deliveryTime: term,
  returnPolicy: term,
  products: suppliedProducts,
  reason: auditReasonSchema.optional(),
});

export const updateSupplierSchema = z
  .strictObject({
    ...supplierFields,
    deliveryTime: term,
    returnPolicy: term,
    products: suppliedProducts,
    status: z.enum(RecordStatus, { error: "must be one of: active, inactive" }),
  })
  .partial()
  .extend({ reason: auditReasonSchema.optional() })
  .refine((body) => Object.keys(body).some((key) => key !== "reason"), {
    message: "at least one field to change is required",
    path: ["body"],
  });

/** Body of PATCH /suppliers/:supplierId/status. */
export const updateSupplierStatusSchema = z.strictObject({
  status: z.enum(RecordStatus, { error: "must be one of: active, inactive" }),
  reason: auditReasonSchema.optional(),
});

export const supplierParamSchema = z.object({ supplierId: idField });

export const listSuppliersQuerySchema = z.object({
  ...paginationFields,
  search: z.string().trim().max(100).optional(),
  supplierType: z.string().trim().max(50).optional(),
  status: z.enum(RecordStatus).optional(),
  /** Only suppliers that supply this variant. */
  variantId: idField.optional(),
});

export type CreateSupplierInput = z.infer<typeof createSupplierSchema>;
export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;
export type SuppliedProductInput = CreateSupplierInput["products"][number];
export type ListSuppliersQuery = z.infer<typeof listSuppliersQuerySchema>;
