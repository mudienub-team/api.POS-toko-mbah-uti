import { z } from "zod";
import { auditReasonSchema } from "@/modules/audit/index.js";
import { decimal, idField, paginationFields, text } from "@/shared/schemas/fields.js";
import { PriceRequestStatus, RecordStatus } from "../constants/statuses.js";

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

/**
 * Visible ASCII only: what 1D/QR scanners emit, and it keeps look-alike values
 * (inner spaces, zero-width characters) from bypassing the unique index.
 * Matching is exact, because Code 39/128 values can be case-sensitive.
 */
const barcodeValue = text(64).regex(/^[!-~]+$/, "must not contain spaces or non-ASCII characters");

export const createBarcodeSchema = z.strictObject({
  barcodeValue,
  barcodeSource: text(50).nullable().optional(),
  reason: auditReasonSchema.optional(),
});

export const replaceBarcodeSchema = createBarcodeSchema.extend({
  barcodeSource: text(50).nullable().default(null),
});

export const updateBarcodeSchema = z
  .strictObject({ barcodeValue, barcodeSource: text(50).nullable() })
  .partial()
  .extend({ reason: auditReasonSchema.optional() })
  .refine(hasChange, NO_CHANGE);

export const generateBarcodeSchema = z.strictObject({ reason: auditReasonSchema.optional() });

const MAX_LABEL_COPIES = 500;
const MAX_TOTAL_COPIES = 1000;

const wholeNumber = (min: number, max: number) =>
  z
    .number({ error: "must be a number" })
    .int("must be a whole number")
    .min(min, `must be at least ${min}`)
    .max(max, `must be at most ${max}`);

const labelSize = (min: number, max: number) =>
  decimal(1, max).min(min, `must be at least ${min}`);

export const printLabelsSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        variantId: idField,
        barcodeId: idField.optional(),
        copies: wholeNumber(1, MAX_LABEL_COPIES).default(1),
      }),
    )
    .min(1, "at least one item is required")
    .max(100)
    .refine(
      (items) => items.reduce((total, item) => total + item.copies, 0) <= MAX_TOTAL_COPIES,
      `total copies must be at most ${MAX_TOTAL_COPIES}`,
    ),
  /** Physical label stock and printer resolution. */
  label: z
    .strictObject({
      widthMm: labelSize(30, 100).default(40),
      heightMm: labelSize(20, 100).default(30),
      dpi: wholeNumber(150, 600).default(203),
    })
    .prefault({}),
});

export const barcodeParamSchema = z.object({
  productId: idField,
  variantId: idField,
  barcodeId: idField,
});
export const barcodeValueParamSchema = z.object({ barcodeValue });

export const productParamSchema = z.object({ productId: idField });
export const variantParamSchema = z.object({ productId: idField, variantId: idField });
export const batchParamSchema = z.object({
  productId: idField,
  variantId: idField,
  batchId: idField,
});
export const requestParamSchema = z.object({ requestId: idField });

export const listProductsQuerySchema = z.object({
  ...paginationFields,
  search: z.string().trim().max(100).optional(),
  categoryId: idField.optional(),
  brandId: idField.optional(),
  status: z.enum(RecordStatus).optional(),
});

export const listBatchesQuerySchema = z.object({
  ...paginationFields,
  status: z.enum(RecordStatus).optional(),
});

export const listPriceRequestsQuerySchema = z.object({
  ...paginationFields,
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
export type CreateBarcodeInput = z.infer<typeof createBarcodeSchema>;
export type UpdateBarcodeInput = z.infer<typeof updateBarcodeSchema>;
export type GenerateBarcodeInput = z.infer<typeof generateBarcodeSchema>;
export type PrintLabelsInput = z.infer<typeof printLabelsSchema>;
export type ListBatchesQuery = z.infer<typeof listBatchesQuerySchema>;
