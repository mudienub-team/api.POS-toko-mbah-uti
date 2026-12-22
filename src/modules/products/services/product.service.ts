import { prisma } from "@/config/database.js";
import type { Prisma } from "@/generated/prisma/client.js";
import { AuditAction, recordAudit } from "@/modules/audit/index.js";
import { UserRole } from "@/shared/constants/roles.js";
import { AppError } from "@/shared/utils/app-error.js";
import { RecordStatus } from "../constants/statuses.js";
import type {
  CreateProductInput,
  CreateVariantInput,
  ListProductsQuery,
  UpdateProductInput,
  UpdateStatusInput,
  UpdateVariantInput,
} from "../schemas/product.schema.js";
import { productInclude, toProductDto, variantSnapshot } from "../utils/dto.js";
import { lockProduct, lockVariant } from "../utils/locks.js";
import { SELLABLE_PRODUCT_WHERE } from "../utils/sellable.js";

type Tx = Prisma.TransactionClient;
type Actor = Express.AuthUser;

const PRODUCT_NOT_FOUND = "Product not found";
const VARIANT_NOT_FOUND = "Variant not found";

const invalidReference = (field: string, message: string) =>
  new AppError(400, "Validation failed", { errors: [{ field, message }] });

async function assertCategoryAndBrand(tx: Tx, categoryId?: string, brandId?: string) {
  if (categoryId && !(await tx.category.findUnique({ where: { categoryId: BigInt(categoryId) } }))) {
    throw invalidReference("categoryId", "category does not exist");
  }
  if (brandId && !(await tx.brand.findUnique({ where: { brandId: BigInt(brandId) } }))) {
    throw invalidReference("brandId", "brand does not exist");
  }
}

async function assertSupplier(tx: Tx, supplierId: string, field: string) {
  const supplier = await tx.supplier.findUnique({ where: { supplierId: BigInt(supplierId) } });
  if (!supplier || supplier.supplierStatus.toLowerCase() !== RecordStatus.ACTIVE) {
    throw invalidReference(field, "supplier does not exist or is inactive");
  }
}

async function loadProduct(tx: Tx, productId: bigint) {
  const product = await tx.product.findUnique({ where: { productId }, include: productInclude });
  if (!product) {
    throw new AppError(404, PRODUCT_NOT_FOUND);
  }
  return product;
}

/** Creates a variant with its primary supplier and one audit entry. */
async function insertVariant(
  tx: Tx,
  productId: bigint,
  input: CreateVariantInput,
  actor: Actor,
  field: string,
) {
  const { supplierId, ...data } = input;
  await assertSupplier(tx, supplierId, field);

  const variant = await tx.productVariant.create({
    data: { ...data, productId, stockQuantity: 0, variantStatus: RecordStatus.ACTIVE },
  });
  await tx.supplierProduct.create({
    data: {
      supplierId: BigInt(supplierId),
      variantId: variant.variantId,
      supplierPrice: data.purchasePrice,
      isPrimary: true,
    },
  });
  await recordAudit(
    {
      actorUserId: actor.userId,
      action: AuditAction.VARIANT_CREATE,
      after: variantSnapshot(variant, BigInt(supplierId)),
    },
    tx,
  );
}

export async function listProducts(query: ListProductsQuery, actor: Actor) {
  const { page, limit, search, categoryId, brandId, status } = query;
  const forCashier = actor.role === UserRole.KASIR;
  const contains = { contains: search, mode: "insensitive" as const };

  const where: Prisma.ProductWhereInput = {
    ...(categoryId ? { categoryId: BigInt(categoryId) } : {}),
    ...(brandId ? { brandId: BigInt(brandId) } : {}),
    // Cashiers only ever see active products, whatever they ask for.
    ...(forCashier
      ? SELLABLE_PRODUCT_WHERE
      : status
        ? { productStatus: status }
        : {}),
    ...(search
      ? {
          OR: [
            { productName: contains },
            {
              variants: {
                some: {
                  variantName: contains,
                  ...(forCashier ? { variantStatus: RecordStatus.ACTIVE } : {}),
                },
              },
            },
          ],
        }
      : {}),
  };

  const [total, products] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({
      where,
      include: productInclude,
      orderBy: { productId: "asc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  return {
    products: products.map((p) => toProductDto(p, forCashier)),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function getProduct(productId: bigint, actor: Actor) {
  const forCashier = actor.role === UserRole.KASIR;
  const product = await loadProduct(prisma, productId);
  if (forCashier && product.productStatus !== RecordStatus.ACTIVE) {
    throw new AppError(404, PRODUCT_NOT_FOUND);
  }
  return { product: toProductDto(product, forCashier) };
}

export async function createProduct(input: CreateProductInput, actor: Actor) {
  return prisma.$transaction(async (tx) => {
    await assertCategoryAndBrand(tx, input.categoryId, input.brandId);

    const product = await tx.product.create({
      data: {
        productName: input.productName,
        categoryId: BigInt(input.categoryId),
        brandId: BigInt(input.brandId),
        productStatus: RecordStatus.ACTIVE,
      },
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: AuditAction.PRODUCT_CREATE,
        after: {
          productId: product.productId,
          productName: product.productName,
          categoryId: product.categoryId,
          brandId: product.brandId,
          status: product.productStatus,
        },
      },
      tx,
    );

    for (const [index, variant] of input.variants.entries()) {
      await insertVariant(tx, product.productId, variant, actor, `variants.${index}.supplierId`);
    }

    return { product: toProductDto(await loadProduct(tx, product.productId), false) };
  });
}

export async function updateProduct(productId: bigint, input: UpdateProductInput, actor: Actor) {
  return prisma.$transaction(async (tx) => {
    await lockProduct(tx, productId);
    const current = await loadProduct(tx, productId);
    await assertCategoryAndBrand(tx, input.categoryId, input.brandId);

    const before: Record<string, string> = {};
    const after: Record<string, string> = {};
    for (const field of ["productName", "categoryId", "brandId"] as const) {
      const next = input[field];
      if (next !== undefined && next !== current[field].toString()) {
        before[field] = current[field].toString();
        after[field] = next;
      }
    }

    if (Object.keys(after).length === 0) {
      return { product: toProductDto(current, false), changed: false };
    }

    await tx.product.update({
      where: { productId },
      data: {
        productName: after.productName,
        categoryId: after.categoryId ? BigInt(after.categoryId) : undefined,
        brandId: after.brandId ? BigInt(after.brandId) : undefined,
      },
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: AuditAction.PRODUCT_UPDATE,
        before: { productId, ...before },
        after: { productId, ...after },
        reason: input.reason,
      },
      tx,
    );

    return { product: toProductDto(await loadProduct(tx, productId), false), changed: true };
  });
}

export async function setProductStatus(productId: bigint, input: UpdateStatusInput, actor: Actor) {
  return prisma.$transaction(async (tx) => {
    await lockProduct(tx, productId);
    const current = await loadProduct(tx, productId);

    if (current.productStatus === input.status) {
      return { product: toProductDto(current, false), changed: false };
    }

    await tx.product.update({ where: { productId }, data: { productStatus: input.status } });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: AuditAction.PRODUCT_STATUS_CHANGE,
        before: { productId, status: current.productStatus },
        after: { productId, status: input.status },
        reason: input.reason,
      },
      tx,
    );

    return { product: toProductDto(await loadProduct(tx, productId), false), changed: true };
  });
}

function assertUniqueVariantName(
  variants: { variantId: bigint; variantName: string }[],
  name: string,
  ownId?: bigint,
) {
  const lower = name.toLowerCase();
  if (variants.some((v) => v.variantId !== ownId && v.variantName.toLowerCase() === lower)) {
    throw new AppError(409, "Variant name already exists for this product");
  }
}

export async function addVariant(productId: bigint, input: CreateVariantInput, actor: Actor) {
  return prisma.$transaction(async (tx) => {
    await lockProduct(tx, productId);
    const product = await loadProduct(tx, productId);
    assertUniqueVariantName(product.variants, input.variantName);

    await insertVariant(tx, productId, input, actor, "supplierId");

    return { product: toProductDto(await loadProduct(tx, productId), false) };
  });
}

export async function updateVariant(
  productId: bigint,
  variantId: bigint,
  input: UpdateVariantInput,
  actor: Actor,
) {
  return prisma.$transaction(async (tx) => {
    await lockProduct(tx, productId);
    await lockVariant(tx, variantId);
    const product = await loadProduct(tx, productId);
    const current = product.variants.find((v) => v.variantId === variantId);
    if (!current) {
      throw new AppError(404, VARIANT_NOT_FOUND);
    }

    const { reason, supplierId, ...fields } = input;
    if (fields.variantName !== undefined) {
      assertUniqueVariantName(product.variants, fields.variantName, variantId);
    }

    // Keep only values that really differ from what is stored.
    const data: Prisma.ProductVariantUpdateInput = {};
    if (fields.variantName !== undefined && fields.variantName !== current.variantName) {
      data.variantName = fields.variantName;
    }
    if (fields.unit !== undefined && fields.unit !== current.unit) {
      data.unit = fields.unit;
    }
    for (const key of ["unitConversion", "purchasePrice", "minimumStock"] as const) {
      const next = fields[key];
      if (next !== undefined && !current[key].equals(next)) {
        data[key] = next;
      }
    }

    const oldSupplierId = current.supplierProducts[0]?.supplierId ?? null;
    const supplierChanged = supplierId !== undefined && BigInt(supplierId) !== oldSupplierId;

    if (Object.keys(data).length === 0 && !supplierChanged) {
      return { product: toProductDto(product, false), changed: false };
    }

    const updated = await tx.productVariant.update({ where: { variantId }, data });

    let newSupplierId = oldSupplierId;
    if (supplierChanged) {
      await assertSupplier(tx, supplierId, "supplierId");
      newSupplierId = BigInt(supplierId);
      await tx.supplierProduct.updateMany({ where: { variantId }, data: { isPrimary: false } });

      const link = await tx.supplierProduct.findFirst({
        where: { variantId, supplierId: newSupplierId },
      });
      if (link) {
        await tx.supplierProduct.update({
          where: { supplierProductId: link.supplierProductId },
          data: { isPrimary: true },
        });
      } else {
        await tx.supplierProduct.create({
          data: {
            variantId,
            supplierId: newSupplierId,
            supplierPrice: updated.purchasePrice,
            isPrimary: true,
          },
        });
      }
    }

    const before = variantSnapshot(current, oldSupplierId);
    const after = variantSnapshot(updated, newSupplierId);
    await recordAudit(
      { actorUserId: actor.userId, action: AuditAction.VARIANT_UPDATE, before, after, reason },
      tx,
    );
    // Price changes also get their own entry so price history is easy to query.
    if (data.purchasePrice !== undefined) {
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: AuditAction.PRICE_CHANGE,
          before: { variantId, purchasePrice: before.purchasePrice },
          after: { variantId, purchasePrice: after.purchasePrice },
          reason,
        },
        tx,
      );
    }

    return { product: toProductDto(await loadProduct(tx, productId), false), changed: true };
  });
}

export async function setVariantStatus(
  productId: bigint,
  variantId: bigint,
  input: UpdateStatusInput,
  actor: Actor,
) {
  return prisma.$transaction(async (tx) => {
    await lockVariant(tx, variantId);
    const product = await loadProduct(tx, productId);
    const current = product.variants.find((v) => v.variantId === variantId);
    if (!current) {
      throw new AppError(404, VARIANT_NOT_FOUND);
    }
    if (current.variantStatus === input.status) {
      return { product: toProductDto(product, false), changed: false };
    }

    await tx.productVariant.update({
      where: { variantId },
      data: { variantStatus: input.status },
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: AuditAction.VARIANT_STATUS_CHANGE,
        before: { productId, variantId, status: current.variantStatus },
        after: { productId, variantId, status: input.status },
        reason: input.reason,
      },
      tx,
    );

    return { product: toProductDto(await loadProduct(tx, productId), false), changed: true };
  });
}
