import { z } from "zod";
import { auditReasonSchema } from "@/modules/audit/index.js";
import { PriceRequestStatus, RecordStatus } from "../constants/statuses.js";

const MAX_BIGINT = 9223372036854775807n;

const idField = z
  .union([z.string(), z.number().int()], { error: "is required" })
  .transform(String)
  .refine((v) => /^[1-9][0-9]{0,18}$/.test(v) && BigInt(v) <= MAX_BIGINT, "must be a positive integer");

const text = (max: number) =>
  z.string({ error: "is required" }).trim().min(1, "is required").max(max, `must be at most ${max} characters`);

/** JSON number with limited decimals, matching the Decimal column scale. */
const decimal = (scale: number, max: number) =>
  z
    .number({ error: "must be a number" })
    .max(max, `must be at most ${max}`)
    .refine((v) => Number(v.toFixed(scale)) === v, `must have at most ${scale} decimal places`);

const MAX_PRICE = 1_000_000_000_000;
const MAX_QUANTITY = 1_000_000_000;

const purchasePrice = decimal(2, MAX_PRICE).min(0, "must be >= 0");
const sellingPrice = decimal(2, MAX_PRICE).positive("must be > 0");
const unitConversion = decimal(4, MAX_QUANTITY).positive("must be > 0");
const minimumStock = decimal(4, MAX_QUANTITY).min(0, "must be >= 0");

const variantFields = {
  variantName: text(150),
  unit: text(30),
  unitConversion,
  purchasePrice,
  minimumStock,
  /** Primary supplier of this variant. */
  supplierId: idField,
};

export const createVariantSchema = z.strictObject({ ...variantFields, sellingPrice });

const productFields = {
  productName: text(200),
  categoryId: idField,
  brandId: idField,
};

export const createProductSchema = z.strictObject({
  ...productFields,
  variants: z
    .array(createVariantSchema)
    .min(1, "at least one variant is required")
    .max(50)
    .refine(
      (list) => new Set(list.map((v) => v.variantName.toLowerCase())).size === list.length,
      "variant names must be unique",
    ),
});

const hasChange = (body: object) => Object.keys(body).some((key) => key !== "reason");
const NO_CHANGE = { message: "at least one field to change is required", path: ["body"] };

export const replaceProductSchema = z.strictObject({
  ...productFields,
  reason: auditReasonSchema.optional(),
});

export const updateProductSchema = z
  .strictObject(productFields)
  .partial()
  .extend({ reason: auditReasonSchema.optional() })
  .refine(hasChange, NO_CHANGE);

/** `sellingPrice` is absent on purpose: it can only change through an approved request. */
export const updateVariantSchema = z
  .strictObject(variantFields)
  .partial()
  .extend({ reason: auditReasonSchema.optional() })
  .refine(hasChange, NO_CHANGE);

export const updateStatusSchema = z.strictObject({
  status: z.enum(RecordStatus, { error: "must be one of: active, inactive" }),
  reason: auditReasonSchema.optional(),
});

export const createPriceRequestSchema = z.strictObject({
  variantId: idField,
  sellingPrice,
  reason: auditReasonSchema,
});

export const approvePriceRequestSchema = z.strictObject({});

export const rejectPriceRequestSchema = z.strictObject({ rejectionReason: auditReasonSchema });

const MIN_EXPIRATION_DATE = "2000-01-01";

/** `null` means the goods do not expire; it has to be stated explicitly. */
const expirationDate = z.iso
  .date({ error: "must be a valid date in YYYY-MM-DD format" })
  .refine((v) => v >= MIN_EXPIRATION_DATE, `must be on or after ${MIN_EXPIRATION_DATE}`)
  .nullable();

const batchFields = {
  batchNumber: text(100),
  quantity: decimal(4, MAX_QUANTITY).min(0, "must be >= 0"),
  expirationDate,
};

export const createBatchSchema = z.strictObject({
  ...batchFields,
  reason: auditReasonSchema.optional(),
});

export const updateBatchSchema = z
  .strictObject({ ...batchFields, status: z.enum(RecordStatus) })
  .partial()
  .extend({ reason: auditReasonSchema.optional() })
  .refine(hasChange, NO_CHANGE);

export const updateBatchTrackingSchema = z.strictObject({
  isBatchTracked: z.boolean({ error: "must be a boolean" }),
  reason: auditReasonSchema.optional(),
});

export const productParamSchema = z.object({ productId: idField });
export const variantParamSchema = z.object({ productId: idField, variantId: idField });
export const batchParamSchema = z.object({
  productId: idField,
  variantId: idField,
  batchId: idField,
});
export const requestParamSchema = z.object({ requestId: idField });

const pagination = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

export const listProductsQuerySchema = z.object({
  ...pagination,
  search: z.string().trim().max(100).optional(),
  categoryId: idField.optional(),
  brandId: idField.optional(),
  status: z.enum(RecordStatus).optional(),
});

export const listBatchesQuerySchema = z.object({
  ...pagination,
  status: z.enum(RecordStatus).optional(),
});

export const listPriceRequestsQuerySchema = z.object({
  ...pagination,
  status: z.enum(PriceRequestStatus).optional(),
  variantId: idField.optional(),
});

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type CreateVariantInput = z.infer<typeof createVariantSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type UpdateVariantInput = z.infer<typeof updateVariantSchema>;
export type UpdateStatusInput = z.infer<typeof updateStatusSchema>;
export type CreatePriceRequestInput = z.infer<typeof createPriceRequestSchema>;
export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;
export type ListPriceRequestsQuery = z.infer<typeof listPriceRequestsQuerySchema>;
export type CreateBatchInput = z.infer<typeof createBatchSchema>;
export type UpdateBatchInput = z.infer<typeof updateBatchSchema>;
export type UpdateBatchTrackingInput = z.infer<typeof updateBatchTrackingSchema>;
export type ListBatchesQuery = z.infer<typeof listBatchesQuerySchema>;
