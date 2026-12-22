import { prisma } from "@/config/database.js";
import type { Prisma, ProductBatch } from "@/generated/prisma/client.js";
import { AuditAction, recordAudit } from "@/modules/audit/index.js";
import { UserRole } from "@/shared/constants/roles.js";
import { AppError } from "@/shared/utils/app-error.js";
import { RecordStatus } from "../constants/statuses.js";
import type {
  CreateBatchInput,
  ListBatchesQuery,
  UpdateBatchInput,
  UpdateBatchTrackingInput,
} from "../schemas/product.schema.js";
import { productInclude, toBatchDto, toProductDto } from "../utils/dto.js";
import { lockProduct, lockVariant } from "../utils/locks.js";

type Tx = Prisma.TransactionClient;
type Actor = Express.AuthUser;

interface VariantRef {
  productId: bigint;
  variantId: bigint;
}

const BATCH_NOT_FOUND = "Batch not found";

/** Cashiers get 404 for anything inactive, so they cannot probe hidden records. */
async function loadVariant(db: Tx, { productId, variantId }: VariantRef, forCashier = false) {
  const variant = await db.productVariant.findFirst({
    where: {
      variantId,
      productId,
      ...(forCashier
        ? {
            variantStatus: RecordStatus.ACTIVE,
            product: { productStatus: RecordStatus.ACTIVE },
          }
        : {}),
    },
    include: { product: true },
  });
  if (!variant) {
    throw new AppError(404, "Variant not found");
  }
  return variant;
}

/** Locks product then variant (same order as variant updates) and requires tracking. */
async function lockTrackedVariant(tx: Tx, ref: VariantRef) {
  await lockProduct(tx, ref.productId);
  await lockVariant(tx, ref.variantId);
  const variant = await loadVariant(tx, ref);
  if (!variant.product.isBatchTracked) {
    throw new AppError(409, "Batch tracking is not enabled for this product");
  }
  return variant;
}

/** Total quantity of the active batches; inactive batches are not stock. */
async function sumActiveBatches(tx: Tx, variantId: bigint) {
  const { _sum } = await tx.productBatch.aggregate({
    where: { variantId, batchStatus: RecordStatus.ACTIVE },
    _sum: { quantity: true },
  });
  return _sum.quantity ?? 0;
}

async function assertUniqueBatchNumber(
  tx: Tx,
  variantId: bigint,
  batchNumber: string,
  ownId?: bigint,
) {
  const duplicate = await tx.productBatch.findFirst({
    where: {
      variantId,
      batchNumber: { equals: batchNumber, mode: "insensitive" },
      ...(ownId ? { batchId: { not: ownId } } : {}),
    },
  });
  if (duplicate) {
    throw new AppError(409, "Batch number already exists for this variant");
  }
}

/**
 * Rewrites the variant's stock from its batches. Must run in the same
 * transaction as the batch write, while the variant row is locked.
 */
async function syncVariantStock(
  tx: Tx,
  variant: { variantId: bigint; stockQuantity: Prisma.Decimal },
  actor: Actor,
  reason: string | undefined,
) {
  const { variantId, stockQuantity: previous } = variant;
  const updated = await tx.productVariant.update({
    where: { variantId },
    data: { stockQuantity: await sumActiveBatches(tx, variantId) },
  });

  if (!previous.equals(updated.stockQuantity)) {
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: AuditAction.STOCK_ADJUSTMENT,
        before: { variantId, stockQuantity: previous },
        after: { variantId, stockQuantity: updated.stockQuantity },
        reason,
      },
      tx,
    );
  }

  return updated.stockQuantity.toString();
}

const batchSnapshot = (batch: ProductBatch) => {
  const { isExpired: _derived, ...snapshot } = toBatchDto(batch);
  return snapshot;
};

const toDate = (value: string | null) => (value === null ? null : new Date(value));

export async function setBatchTracking(
  productId: bigint,
  input: UpdateBatchTrackingInput,
  actor: Actor,
) {
  return prisma.$transaction(async (tx) => {
    await lockProduct(tx, productId);
    const product = await tx.product.findUnique({
      where: { productId },
      include: productInclude,
    });
    if (!product) {
      throw new AppError(404, "Product not found");
    }
    if (product.isBatchTracked === input.isBatchTracked) {
      return { product: toProductDto(product, false), changed: false };
    }

    // Turning tracking on must not leave stock that no batch accounts for.
    if (input.isBatchTracked) {
      const mismatched: string[] = [];
      for (const variant of product.variants) {
        await lockVariant(tx, variant.variantId);
        const total = await sumActiveBatches(tx, variant.variantId);
        if (!variant.stockQuantity.equals(total)) {
          mismatched.push(variant.variantId.toString());
        }
      }
      if (mismatched.length > 0) {
        throw new AppError(409, "Variant stock does not match its batch total", {
          variantIds: mismatched,
        });
      }
    }

    await tx.product.update({
      where: { productId },
      data: { isBatchTracked: input.isBatchTracked },
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: AuditAction.BATCH_TRACKING_CHANGE,
        before: { productId, isBatchTracked: product.isBatchTracked },
        after: { productId, isBatchTracked: input.isBatchTracked },
        reason: input.reason,
      },
      tx,
    );

    return {
      product: toProductDto({ ...product, isBatchTracked: input.isBatchTracked }, false),
      changed: true,
    };
  });
}

export async function listBatches(ref: VariantRef, query: ListBatchesQuery, actor: Actor) {
  const { page, limit, status } = query;
  const forCashier = actor.role === UserRole.KASIR;
  const variant = await loadVariant(prisma, ref, forCashier);

  const where: Prisma.ProductBatchWhereInput = {
    variantId: ref.variantId,
    // Cashiers only ever see active batches, whatever they ask for.
    ...(forCashier ? { batchStatus: RecordStatus.ACTIVE } : status ? { batchStatus: status } : {}),
  };

  const [total, batches] = await Promise.all([
    prisma.productBatch.count({ where }),
    prisma.productBatch.findMany({
      where,
      // First expired, first out.
      orderBy: [{ expirationDate: { sort: "asc", nulls: "last" } }, { batchId: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  return {
    isBatchTracked: variant.product.isBatchTracked,
    stockQuantity: variant.stockQuantity.toString(),
    batches: batches.map(toBatchDto),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function getBatch(ref: VariantRef, batchId: bigint, actor: Actor) {
  const forCashier = actor.role === UserRole.KASIR;
  await loadVariant(prisma, ref, forCashier);

  const batch = await prisma.productBatch.findFirst({
    where: {
      batchId,
      variantId: ref.variantId,
      ...(forCashier ? { batchStatus: RecordStatus.ACTIVE } : {}),
    },
  });
  if (!batch) {
    throw new AppError(404, BATCH_NOT_FOUND);
  }
  return { batch: toBatchDto(batch) };
}

export async function createBatch(ref: VariantRef, input: CreateBatchInput, actor: Actor) {
  return prisma.$transaction(async (tx) => {
    const variant = await lockTrackedVariant(tx, ref);
    await assertUniqueBatchNumber(tx, ref.variantId, input.batchNumber);

    const batch = await tx.productBatch.create({
      data: {
        variantId: ref.variantId,
        batchNumber: input.batchNumber,
        quantity: input.quantity,
        expirationDate: toDate(input.expirationDate),
        batchStatus: RecordStatus.ACTIVE,
      },
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: AuditAction.BATCH_CREATE,
        after: batchSnapshot(batch),
        reason: input.reason,
      },
      tx,
    );

    const stockQuantity = await syncVariantStock(tx, variant, actor, input.reason);
    return { batch: toBatchDto(batch), stockQuantity };
  });
}

export async function updateBatch(
  ref: VariantRef,
  batchId: bigint,
  input: UpdateBatchInput,
  actor: Actor,
) {
  return prisma.$transaction(async (tx) => {
    const variant = await lockTrackedVariant(tx, ref);
    const current = await tx.productBatch.findFirst({
      where: { batchId, variantId: ref.variantId },
    });
    if (!current) {
      throw new AppError(404, BATCH_NOT_FOUND);
    }

    // Keep only values that really differ from what is stored.
    const data: Prisma.ProductBatchUpdateInput = {};
    const { batchNumber, quantity, expirationDate, status, reason } = input;
    if (batchNumber !== undefined && batchNumber !== current.batchNumber) {
      await assertUniqueBatchNumber(tx, ref.variantId, batchNumber, batchId);
      data.batchNumber = batchNumber;
    }
    if (quantity !== undefined && !current.quantity.equals(quantity)) {
      data.quantity = quantity;
    }
    if (expirationDate !== undefined && expirationDate !== toBatchDto(current).expirationDate) {
      data.expirationDate = toDate(expirationDate);
    }
    if (status !== undefined && status !== current.batchStatus) {
      data.batchStatus = status;
    }

    if (Object.keys(data).length === 0) {
      return {
        batch: toBatchDto(current),
        stockQuantity: variant.stockQuantity.toString(),
        changed: false,
      };
    }

    const updated = await tx.productBatch.update({ where: { batchId }, data });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: AuditAction.BATCH_UPDATE,
        before: batchSnapshot(current),
        after: batchSnapshot(updated),
        reason,
      },
      tx,
    );

    const stockQuantity = await syncVariantStock(tx, variant, actor, reason);
    return { batch: toBatchDto(updated), stockQuantity, changed: true };
  });
}
