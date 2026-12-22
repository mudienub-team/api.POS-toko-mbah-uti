import { prisma } from "@/config/database.js";
import { AppError } from "@/shared/utils/app-error.js";
import type { PrintLabelsInput } from "../schemas/product.schema.js";
import { detectSymbology } from "../utils/barcode-format.js";
import { renderLabelSvg } from "../utils/label-svg.js";
import { SELLABLE_VARIANT_WHERE } from "../utils/sellable.js";

/**
 * Builds print-ready labels. Read-only: a variant without a barcode is reported
 * instead of getting one silently. Each label is returned once with `copies`, so
 * the payload does not grow with the number of prints.
 */
export async function buildLabels({ items, label }: PrintLabelsInput) {
  const variants = await prisma.productVariant.findMany({
    where: { ...SELLABLE_VARIANT_WHERE, variantId: { in: items.map((i) => BigInt(i.variantId)) } },
    include: {
      product: { select: { productName: true } },
      barcodes: { orderBy: { barcodeId: "asc" } },
    },
  });
  const byId = new Map(variants.map((v) => [v.variantId.toString(), v]));
  const errors: { field: string; message: string }[] = [];

  const labels = items.flatMap((item, index) => {
    const variant = byId.get(item.variantId);
    if (!variant) {
      errors.push({ field: `items.${index}.variantId`, message: "variant not found or inactive" });
      return [];
    }
    // Without an explicit choice the oldest barcode is printed.
    const barcode = item.barcodeId
      ? variant.barcodes.find((b) => b.barcodeId.toString() === item.barcodeId)
      : variant.barcodes[0];
    if (!barcode) {
      errors.push(
        item.barcodeId
          ? { field: `items.${index}.barcodeId`, message: "barcode not found on this variant" }
          : { field: `items.${index}.variantId`, message: "variant has no barcode" },
      );
      return [];
    }

    const content = {
      productName: variant.product.productName,
      variantName: variant.variantName,
      sellingPrice: variant.sellingPrice.toString(),
      barcodeValue: barcode.barcodeValue,
      symbology: detectSymbology(barcode.barcodeValue),
    };
    return [{ variantId: item.variantId, ...content, item }];
  });

  if (errors.length > 0) {
    throw new AppError(400, "Validation failed", { errors });
  }

  return {
    label,
    totalCopies: items.reduce((total, item) => total + item.copies, 0),
    labels: labels.map(({ item, ...content }) => ({
      ...content,
      copies: item.copies,
      svg: renderLabelSvg(content, label),
    })),
  };
}
