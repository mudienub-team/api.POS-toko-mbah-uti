import { prisma } from "@/config/database.js";
import type { Prisma } from "@/generated/prisma/client.js";
import { AuditAction, recordAudit } from "@/modules/audit/index.js";
import { RecordStatus } from "@/modules/products/index.js";
import { AppError } from "@/shared/utils/app-error.js";
import { SUPPLIER_NOT_FOUND } from "../constants/errors.js";
import type {
  CreateSupplierInput,
  ListSuppliersQuery,
  UpdateSupplierInput,
} from "../schemas/supplier.schema.js";
import { supplierInclude, toSupplierDetailDto, toSupplierDto } from "../utils/dto.js";
import { syncSuppliedProducts } from "./supplier-product.service.js";

type Actor = Express.AuthUser;

const DETAIL_FIELDS = [
  "supplierName",
  "supplierType",
  "contact",
  "phone",
  "address",
  "deliveryTime",
  "returnPolicy",
] as const;

async function loadSupplier(tx: Prisma.TransactionClient, supplierId: bigint) {
  const supplier = await tx.supplier.findUnique({
    where: { supplierId },
    include: supplierInclude,
  });
  if (!supplier) {
    throw new AppError(404, SUPPLIER_NOT_FOUND);
  }
  return supplier;
}

export async function listSuppliers(query: ListSuppliersQuery) {
  const { page, limit, search, supplierType, status, variantId } = query;
  const contains = { contains: search, mode: "insensitive" as const };

  const where: Prisma.SupplierWhereInput = {
    ...(status ? { supplierStatus: status } : {}),
    ...(supplierType
      ? { supplierType: { equals: supplierType, mode: "insensitive" as const } }
      : {}),
    ...(variantId ? { supplierProducts: { some: { variantId: BigInt(variantId) } } } : {}),
    ...(search
      ? { OR: [{ supplierName: contains }, { contact: contains }, { phone: contains }] }
      : {}),
  };

  const [total, suppliers] = await Promise.all([
    prisma.supplier.count({ where }),
    prisma.supplier.findMany({
      where,
      orderBy: { supplierId: "asc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  return {
    suppliers: suppliers.map(toSupplierDto),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function getSupplier(supplierId: bigint) {
  return { supplier: toSupplierDetailDto(await loadSupplier(prisma, supplierId)) };
}

export async function createSupplier(input: CreateSupplierInput, actor: Actor) {
  const { products, ...fields } = input;

  return prisma.$transaction(async (tx) => {
    const { supplierId } = await tx.supplier.create({
      data: { ...fields, supplierStatus: RecordStatus.ACTIVE },
    });
    await syncSuppliedProducts(tx, supplierId, products);

    const supplier = toSupplierDetailDto(await loadSupplier(tx, supplierId));
    await recordAudit(
      { actorUserId: actor.userId, action: AuditAction.SUPPLIER_CREATE, after: supplier },
      tx,
    );

    return { supplier };
  });
}

/**
 * Handles PUT, PATCH and the status endpoint; only values that really differ are written and
 * audited. Deactivating keeps the supplier row and its product links, so history stays readable.
 */
export async function updateSupplier(supplierId: bigint, input: UpdateSupplierInput, actor: Actor) {
  const { products, status, reason, ...fields } = input;

  return prisma.$transaction(async (tx) => {
    // NO KEY UPDATE, so that linking a variant to this supplier elsewhere
    // (a foreign key check) is not blocked and cannot deadlock with us.
    await tx.$queryRaw`SELECT 1 FROM "supplier" WHERE "supplier_id" = ${supplierId} FOR NO KEY UPDATE`;
    const current = await loadSupplier(tx, supplierId);

    const data: Prisma.SupplierUpdateInput = {};
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    for (const field of DETAIL_FIELDS) {
      const next = fields[field];
      if (next !== undefined && next !== current[field]) {
        Object.assign(data, { [field]: next });
        before[field] = current[field];
        after[field] = next;
      }
    }

    const productChange = products
      ? await syncSuppliedProducts(tx, supplierId, products)
      : null;
    if (productChange) {
      before.products = productChange.before;
      after.products = productChange.after;
    }

    const hasDetailChange = Object.keys(after).length > 0;
    const hasStatusChange = status !== undefined && status !== current.supplierStatus;
    if (!hasDetailChange && !hasStatusChange) {
      return { supplier: toSupplierDetailDto(current), changed: false };
    }

    if (hasStatusChange) {
      data.supplierStatus = status;
    }
    await tx.supplier.update({ where: { supplierId }, data });

    if (hasDetailChange) {
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: AuditAction.SUPPLIER_UPDATE,
          before: { supplierId, ...before },
          after: { supplierId, ...after },
          reason,
        },
        tx,
      );
    }
    if (hasStatusChange) {
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: AuditAction.SUPPLIER_STATUS_CHANGE,
          before: { supplierId, status: current.supplierStatus },
          after: { supplierId, status },
          reason,
        },
        tx,
      );
    }

    return { supplier: toSupplierDetailDto(await loadSupplier(tx, supplierId)), changed: true };
  });
}
