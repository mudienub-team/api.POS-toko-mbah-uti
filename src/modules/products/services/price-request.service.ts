import { prisma } from "@/config/database.js";
import type { Prisma } from "@/generated/prisma/client.js";
import { AuditAction, recordAudit } from "@/modules/audit/index.js";
import { AppError } from "@/shared/utils/app-error.js";
import { PriceRequestStatus } from "../constants/statuses.js";
import type {
  CreatePriceRequestInput,
  ListPriceRequestsQuery,
} from "../schemas/product.schema.js";
import { toPriceRequestDto } from "../utils/dto.js";
import { lockVariant } from "../utils/locks.js";

const ALREADY_PENDING = "This variant already has a pending price change request";
const ALREADY_REVIEWED = "Price change request has already been reviewed";

export async function listPriceRequests(query: ListPriceRequestsQuery) {
  const { page, limit, status, variantId } = query;
  const where: Prisma.PriceChangeRequestWhereInput = {
    ...(status ? { status } : {}),
    ...(variantId ? { variantId: BigInt(variantId) } : {}),
  };

  const [total, requests] = await Promise.all([
    prisma.priceChangeRequest.count({ where }),
    prisma.priceChangeRequest.findMany({
      where,
      orderBy: { requestId: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  return {
    requests: requests.map(toPriceRequestDto),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function createPriceRequest(input: CreatePriceRequestInput, actor: Express.AuthUser) {
  const variantId = BigInt(input.variantId);

  try {
    return await prisma.$transaction(async (tx) => {
      await lockVariant(tx, variantId);
      const variant = await tx.productVariant.findUnique({ where: { variantId } });
      if (!variant) {
        throw new AppError(404, "Variant not found");
      }

      const pending = await tx.priceChangeRequest.findFirst({
        where: { variantId, status: PriceRequestStatus.PENDING },
      });
      if (pending) {
        throw new AppError(409, ALREADY_PENDING);
      }
      if (variant.sellingPrice.equals(input.sellingPrice)) {
        throw new AppError(400, "Proposed price is the same as the current price");
      }

      const created = await tx.priceChangeRequest.create({
        data: {
          variantId,
          currentPrice: variant.sellingPrice,
          proposedPrice: input.sellingPrice,
          reason: input.reason,
          status: PriceRequestStatus.PENDING,
          requestedById: BigInt(actor.userId),
        },
      });
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: AuditAction.PRICE_CHANGE_REQUEST,
          before: { variantId, sellingPrice: variant.sellingPrice },
          after: toPriceRequestDto(created),
          reason: input.reason,
        },
        tx,
      );

      return { request: toPriceRequestDto(created) };
    });
  } catch (error) {
    // The partial unique index is the final guard against duplicates.
    if ((error as { code?: unknown }).code === "P2002") {
      throw new AppError(409, ALREADY_PENDING);
    }
    throw error;
  }
}

/**
 * Moves a PENDING request to its final status. The conditional update makes sure
 * only one of two concurrent reviews can win.
 */
async function claimRequest(
  tx: Prisma.TransactionClient,
  requestId: bigint,
  data: Prisma.PriceChangeRequestUncheckedUpdateManyInput,
) {
  const request = await tx.priceChangeRequest.findUnique({ where: { requestId } });
  if (!request) {
    throw new AppError(404, "Price change request not found");
  }

  const written = await tx.priceChangeRequest.updateMany({
    where: { requestId, status: PriceRequestStatus.PENDING },
    data,
  });
  if (written.count !== 1) {
    throw new AppError(409, ALREADY_REVIEWED);
  }

  return tx.priceChangeRequest.findUniqueOrThrow({ where: { requestId } });
}

export async function approvePriceRequest(requestId: bigint, actor: Express.AuthUser) {
  return prisma.$transaction(async (tx) => {
    const request = await claimRequest(tx, requestId, {
      status: PriceRequestStatus.APPROVED,
      reviewedById: BigInt(actor.userId),
      reviewedAt: new Date(),
    });
    const { variantId } = request;

    await lockVariant(tx, variantId);
    const variant = await tx.productVariant.findUniqueOrThrow({ where: { variantId } });
    await tx.productVariant.update({
      where: { variantId },
      data: { sellingPrice: request.proposedPrice },
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: AuditAction.PRICE_CHANGE,
        before: { requestId, variantId, sellingPrice: variant.sellingPrice },
        after: { requestId, variantId, sellingPrice: request.proposedPrice },
        reason: request.reason,
      },
      tx,
    );

    return { request: toPriceRequestDto(request) };
  });
}

export async function rejectPriceRequest(
  requestId: bigint,
  rejectionReason: string,
  actor: Express.AuthUser,
) {
  return prisma.$transaction(async (tx) => {
    const request = await claimRequest(tx, requestId, {
      status: PriceRequestStatus.REJECTED,
      reviewedById: BigInt(actor.userId),
      reviewedAt: new Date(),
      rejectionReason,
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: AuditAction.PRICE_CHANGE_REJECT,
        before: { requestId, status: PriceRequestStatus.PENDING },
        after: toPriceRequestDto(request),
        reason: rejectionReason,
      },
      tx,
    );

    return { request: toPriceRequestDto(request) };
  });
}
