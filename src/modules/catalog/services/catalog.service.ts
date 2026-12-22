import { prisma } from "@/config/database.js";
import type { Prisma } from "@/generated/prisma/client.js";
import { AuditAction, recordAudit } from "@/modules/audit/index.js";
import { AppError } from "@/shared/utils/app-error.js";
import type { ListCatalogQuery } from "../schemas/catalog.schema.js";

type Tx = Prisma.TransactionClient;
type Actor = Express.AuthUser;

interface Row {
  id: bigint;
  name: string;
}

/** Table access for one master data type; the rules below are shared by both. */
export interface CatalogResource {
  key: "category" | "brand";
  listKey: "categories" | "brands";
  label: "Category" | "Brand";
  idKey: "categoryId" | "brandId";
  nameKey: "categoryName" | "brandName";
  createAction: AuditAction;
  updateAction: AuditAction;
  count(search?: string): Promise<number>;
  findMany(search: string | undefined, skip: number, take: number): Promise<Row[]>;
  find(db: Tx, id: bigint): Promise<Row | null>;
  lock(tx: Tx, id: bigint): Promise<unknown>;
  create(tx: Tx, name: string): Promise<Row>;
  rename(tx: Tx, id: bigint, name: string): Promise<Row>;
}

const contains = (search: string) => ({ contains: search, mode: "insensitive" as const });

const toCategory = (row: { categoryId: bigint; categoryName: string }): Row => ({
  id: row.categoryId,
  name: row.categoryName,
});

const toBrand = (row: { brandId: bigint; brandName: string }): Row => ({
  id: row.brandId,
  name: row.brandName,
});

export const categoryResource: CatalogResource = {
  key: "category",
  listKey: "categories",
  label: "Category",
  idKey: "categoryId",
  nameKey: "categoryName",
  createAction: AuditAction.CATEGORY_CREATE,
  updateAction: AuditAction.CATEGORY_UPDATE,
  count: (search) =>
    prisma.category.count({ where: search ? { categoryName: contains(search) } : {} }),
  findMany: async (search, skip, take) => {
    const rows = await prisma.category.findMany({
      where: search ? { categoryName: contains(search) } : {},
      orderBy: { categoryName: "asc" },
      skip,
      take,
    });
    return rows.map(toCategory);
  },
  find: async (db, categoryId) => {
    const row = await db.category.findUnique({ where: { categoryId } });
    return row && toCategory(row);
  },
  lock: (tx, id) =>
    tx.$queryRaw`SELECT 1 FROM "category" WHERE "category_id" = ${id} FOR NO KEY UPDATE`,
  create: async (tx, categoryName) =>
    toCategory(await tx.category.create({ data: { categoryName } })),
  rename: async (tx, categoryId, categoryName) =>
    toCategory(await tx.category.update({ where: { categoryId }, data: { categoryName } })),
};

export const brandResource: CatalogResource = {
  key: "brand",
  listKey: "brands",
  label: "Brand",
  idKey: "brandId",
  nameKey: "brandName",
  createAction: AuditAction.BRAND_CREATE,
  updateAction: AuditAction.BRAND_UPDATE,
  count: (search) => prisma.brand.count({ where: search ? { brandName: contains(search) } : {} }),
  findMany: async (search, skip, take) => {
    const rows = await prisma.brand.findMany({
      where: search ? { brandName: contains(search) } : {},
      orderBy: { brandName: "asc" },
      skip,
      take,
    });
    return rows.map(toBrand);
  },
  find: async (db, brandId) => {
    const row = await db.brand.findUnique({ where: { brandId } });
    return row && toBrand(row);
  },
  lock: (tx, id) => tx.$queryRaw`SELECT 1 FROM "brand" WHERE "brand_id" = ${id} FOR NO KEY UPDATE`,
  create: async (tx, brandName) => toBrand(await tx.brand.create({ data: { brandName } })),
  rename: async (tx, brandId, brandName) =>
    toBrand(await tx.brand.update({ where: { brandId }, data: { brandName } })),
};

const toDto = (resource: CatalogResource, row: Row) => ({
  [resource.idKey]: row.id.toString(),
  [resource.nameKey]: row.name,
});

/** The unique index is the only duplicate check, so concurrent requests cannot slip past it. */
async function rejectDuplicate<T>(resource: CatalogResource, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if ((error as { code?: unknown }).code === "P2002") {
      throw new AppError(409, `${resource.label} name already exists`);
    }
    throw error;
  }
}

async function load(resource: CatalogResource, db: Tx, id: bigint) {
  const row = await resource.find(db, id);
  if (!row) {
    throw new AppError(404, `${resource.label} not found`);
  }
  return row;
}

export async function list(resource: CatalogResource, query: ListCatalogQuery) {
  const { page, limit, search } = query;
  const [total, rows] = await Promise.all([
    resource.count(search),
    resource.findMany(search, (page - 1) * limit, limit),
  ]);

  return {
    [resource.listKey]: rows.map((row) => toDto(resource, row)),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function get(resource: CatalogResource, id: bigint) {
  return { [resource.key]: toDto(resource, await load(resource, prisma, id)) };
}

export async function create(resource: CatalogResource, name: string, actor: Actor) {
  return rejectDuplicate(resource, () =>
    prisma.$transaction(async (tx) => {
      const data = toDto(resource, await resource.create(tx, name));
      await recordAudit(
        { actorUserId: actor.userId, action: resource.createAction, after: data },
        tx,
      );
      return { [resource.key]: data };
    }),
  );
}

export async function rename(
  resource: CatalogResource,
  input: { id: bigint; name: string; reason?: string },
  actor: Actor,
) {
  const { id, name, reason } = input;

  return rejectDuplicate(resource, () =>
    prisma.$transaction(async (tx) => {
      await resource.lock(tx, id);
      const current = await load(resource, tx, id);
      if (current.name === name) {
        return { [resource.key]: toDto(resource, current), changed: false };
      }

      const data = toDto(resource, await resource.rename(tx, id, name));
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: resource.updateAction,
          before: toDto(resource, current),
          after: data,
          reason,
        },
        tx,
      );
      return { [resource.key]: data, changed: true };
    }),
  );
}
