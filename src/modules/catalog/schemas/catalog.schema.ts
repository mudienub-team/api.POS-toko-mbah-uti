import { z } from "zod";
import { auditReasonSchema } from "@/modules/audit/index.js";
import { idField, paginationFields, text } from "@/shared/schemas/fields.js";

// Repeated inner spaces are collapsed so they cannot be used to create a look-alike name.
const name = text(100).transform((value) => value.replace(/\s+/g, " "));

export const createCategorySchema = z.strictObject({ categoryName: name });
export const updateCategorySchema = z.strictObject({
  categoryName: name,
  reason: auditReasonSchema.optional(),
});

export const createBrandSchema = z.strictObject({ brandName: name });
export const updateBrandSchema = z.strictObject({
  brandName: name,
  reason: auditReasonSchema.optional(),
});

export const catalogParamSchema = z.object({ id: idField });

export const listCatalogQuerySchema = z.object({
  ...paginationFields,
  search: z.string().trim().max(100).optional(),
});

export type ListCatalogQuery = z.infer<typeof listCatalogQuerySchema>;
