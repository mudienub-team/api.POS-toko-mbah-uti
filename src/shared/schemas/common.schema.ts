import { z } from "zod";

/** Envelope `{ message, data }` yang dipakai semua response sukses. */
export function apiResponseSchema<T extends z.ZodType>(data: T) {
  return z.object({ message: z.string(), data });
}

/** Response error umum: `data` bernilai null. */
export const errorResponseSchema = z.object({
  message: z.string(),
  data: z.null(),
});

/** Response error validasi (400): `data.errors` berisi daftar field bermasalah. */
export const validationErrorResponseSchema = z.object({
  message: z.string(),
  data: z.object({
    errors: z.array(z.object({ field: z.string(), message: z.string() })),
  }),
});
