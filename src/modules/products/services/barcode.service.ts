import { prisma } from "@/config/database.js";
import type { Prisma } from "@/generated/prisma/client.js";
import { AuditAction, recordAudit } from "@/modules/audit/index.js";
import { UserRole } from "@/shared/constants/roles.js";
import { AppError } from "@/shared/utils/app-error.js";
import type {
  CreateBarcodeInput,
  GenerateBarcodeInput,
  UpdateBarcodeInput,
} from "../schemas/product.schema.js";
import { buildInternalBarcode, INTERNAL_BARCODE_SOURCE } from "../utils/barcode-format.js";
import { productInclude, toBarcodeDto, toProductDto } from "../utils/dto.js";
import { lockVariant } from "../utils/locks.js";
import { SELLABLE_VARIANT_WHERE } from "../utils/sellable.js";

type Tx = Prisma.TransactionClient;
type Actor = Express.AuthUser;

interface VariantRef {
  productId: bigint;
  variantId: bigint;
}

const BARCODE_NOT_FOUND = "Barcode not found";
const BARCODE_TAKEN = "Barcode is already registered";
/** Upper bound on skipping numbers that someone already registered by hand. */
const MAX_GENERATE_ATTEMPTS = 20;

/** The unique index is the only duplicate check, so concurrent requests cannot slip past it. */
async function rejectDuplicate<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if ((error as { code?: unknown }).code === "P2002") {
      throw new AppError(409, BARCODE_TAKEN);
    }
    throw error;
  }
}

/** Cashiers only reach variants that can be sold. */
async function assertVariant(db: Tx, { productId, variantId }: VariantRef, forCashier = false) {
  const variant = await db.productVariant.findFirst({
    where: { ...(forCashier ? SELLABLE_VARIANT_WHERE : {}), variantId, productId },
  });
  if (!variant) {
    throw new AppError(404, "Variant not found");
  }
}

export async function listBarcodes(ref: VariantRef, actor: Actor) {
  await assertVariant(prisma, ref, actor.role === UserRole.KASIR);
  const barcodes = await prisma.barcode.findMany({
    where: { variantId: ref.variantId },
    orderBy: { barcodeId: "asc" },
  });
  return { barcodes: barcodes.map(toBarcodeDto) };
}

/** Scan lookup: resolves through the unique index on `barcode_value`. */
export async function findByBarcode(barcodeValue: string, actor: Actor) {
  const forCashier = actor.role === UserRole.KASIR;
  const barcode = await prisma.barcode.findUnique({
    where: { barcodeValue, ...(forCashier ? { variant: SELLABLE_VARIANT_WHERE } : {}) },
    include: { variant: { select: { productId: true } } },
  });
  if (!barcode) {
    throw new AppError(404, BARCODE_NOT_FOUND);
  }

  const product = await prisma.product.findUnique({
    where: { productId: barcode.variant.productId },
    include: {
      ...productInclude,
      variants: { ...productInclude.variants, where: { variantId: barcode.variantId } },
    },
  });
  if (!product) {
    throw new AppError(404, BARCODE_NOT_FOUND);
  }

  const { variants, ...productData } = toProductDto(product, forCashier);
  const variant = variants[0];
  // The variant may have been deactivated between the two reads.
  if (!variant) {
    throw new AppError(404, BARCODE_NOT_FOUND);
  }

  return { barcode: toBarcodeDto(barcode), product: productData, variant };
}

export async function createBarcode(ref: VariantRef, input: CreateBarcodeInput, actor: Actor) {
  const { reason, ...data } = input;

  return rejectDuplicate(() =>
    prisma.$transaction(async (tx) => {
      await assertVariant(tx, ref);
      const barcode = toBarcodeDto(
        await tx.barcode.create({ data: { ...data, variantId: ref.variantId } }),
      );
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: AuditAction.BARCODE_CREATE,
          after: { productId: ref.productId, ...barcode },
          reason,
        },
        tx,
      );
      return { barcode };
    }),
  );
}

export async function updateBarcode(
  ref: VariantRef & { barcodeId: bigint },
  input: UpdateBarcodeInput,
  actor: Actor,
) {
  const { reason, barcodeValue, barcodeSource } = input;
  const { productId, variantId, barcodeId } = ref;

  return rejectDuplicate(() =>
    prisma.$transaction(async (tx) => {
      // Keeps the audited "before" value stable under concurrent updates.
      await lockVariant(tx, variantId);
      await assertVariant(tx, ref);
      const current = await tx.barcode.findFirst({ where: { barcodeId, variantId } });
      if (!current) {
        throw new AppError(404, BARCODE_NOT_FOUND);
      }

      const isValueSame = barcodeValue === undefined || barcodeValue === current.barcodeValue;
      const isSourceSame = barcodeSource === undefined || barcodeSource === current.barcodeSource;
      if (isValueSame && isSourceSame) {
        return { barcode: toBarcodeDto(current), changed: false };
      }

      const barcode = toBarcodeDto(
        await tx.barcode.update({ where: { barcodeId }, data: { barcodeValue, barcodeSource } }),
      );
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: AuditAction.BARCODE_UPDATE,
          before: { productId, ...toBarcodeDto(current) },
          after: { productId, ...barcode },
          reason,
        },
        tx,
      );
      return { barcode, changed: true };
    }),
  );
}

async function takeUnusedInternalValue(tx: Tx): Promise<string> {
  for (let attempt = 0; attempt < MAX_GENERATE_ATTEMPTS; attempt += 1) {
    const [row] = await tx.$queryRaw<
      { value: bigint }[]
    >`SELECT nextval('internal_barcode_seq') AS value`;
    const barcodeValue = buildInternalBarcode(row!.value);
    if (!(await tx.barcode.findUnique({ where: { barcodeValue } }))) {
      return barcodeValue;
    }
  }
  throw new AppError(409, "Could not find an unused internal barcode, please try again");
}

/**
 * Gives a variant without any barcode an internal EAN-13. Repeating the request
 * returns the existing internal code. The variant lock stops two concurrent
 * requests from both creating one.
 */
export async function generateBarcode(ref: VariantRef, input: GenerateBarcodeInput, actor: Actor) {
  return rejectDuplicate(() =>
    prisma.$transaction(async (tx) => {
      await lockVariant(tx, ref.variantId);
      await assertVariant(tx, ref);

      const existing = await tx.barcode.findMany({
        where: { variantId: ref.variantId },
        orderBy: { barcodeId: "asc" },
      });
      const internal = existing.find((b) => b.barcodeSource === INTERNAL_BARCODE_SOURCE);
      if (internal) {
        return { barcode: toBarcodeDto(internal), created: false };
      }
      if (existing.length > 0) {
        throw new AppError(409, "Variant already has a barcode");
      }

      const barcodeValue = await takeUnusedInternalValue(tx);
      const barcode = toBarcodeDto(
        await tx.barcode.create({
          data: {
            variantId: ref.variantId,
            barcodeValue,
            barcodeSource: INTERNAL_BARCODE_SOURCE,
          },
        }),
      );
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: AuditAction.BARCODE_GENERATE,
          after: { productId: ref.productId, ...barcode },
          reason: input.reason,
        },
        tx,
      );
      return { barcode, created: true };
    }),
  );
}
