import { z } from "zod";

const MAX_BIGINT = 9223372036854775807n;

/** Database id sent as a string or an integer; always parsed into a string. */
export const idField = z
  .union([z.string(), z.number().int()], { error: "is required" })
  .transform(String)
  .refine((v) => /^[1-9][0-9]{0,18}$/.test(v) && BigInt(v) <= MAX_BIGINT, "must be a positive integer");

/** Required trimmed text. */
export const text = (max: number) =>
  z.string({ error: "is required" }).trim().min(1, "is required").max(max, `must be at most ${max} characters`);

/** JSON number with limited decimals, matching the Decimal column scale. */
export const decimal = (scale: number, max: number) =>
  z
    .number({ error: "must be a number" })
    .max(max, `must be at most ${max}`)
    .refine((v) => Number(v.toFixed(scale)) === v, `must have at most ${scale} decimal places`);

export const paginationFields = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};
