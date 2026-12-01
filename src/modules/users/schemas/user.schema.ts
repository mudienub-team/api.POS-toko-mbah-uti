import { z } from "zod";
import { UserRole } from "@/shared/constants/roles.js";
import { userRoleSchema } from "@/modules/auth/index.js";

export const USER_LIST_DEFAULT_LIMIT = 20;
export const USER_LIST_MAX_LIMIT = 100;

export const createUserSchema = z.object({
  username: z
    .string({ error: "is required" })
    .trim()
    .min(3, "must be at least 3 characters")
    .max(100, "must be at most 100 characters")
    .regex(/^[A-Za-z0-9._-]+$/, "may only contain letters, numbers, '.', '_' and '-'"),
  identityData: z
    .string({ error: "is required" })
    .trim()
    .min(1, "is required")
    .max(255, "must be at most 255 characters"),
  // bcrypt only uses the first 72 bytes, so reject anything longer.
  password: z
    .string({ error: "is required" })
    .min(8, "must be at least 8 characters")
    .refine((value) => Buffer.byteLength(value, "utf8") <= 72, {
      message: "must be at most 72 bytes",
    }),
  role: z.enum(UserRole, { error: "must be one of: kasir, admin, owner" }),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;

export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(USER_LIST_MAX_LIMIT)
    .default(USER_LIST_DEFAULT_LIMIT),
  role: z.enum(UserRole).optional(),
  search: z.string().trim().max(100).optional(),
});

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

// --- Response (dipakai untuk dokumentasi API; lihat src/docs/openapi.ts) ---

export const userResponseSchema = z.object({
  userId: z.string(),
  username: z.string(),
  identityData: z.string(),
  role: userRoleSchema,
  accountStatus: z.string(),
});

export const userListResponseDataSchema = z.object({
  users: z.array(userResponseSchema),
  pagination: z.object({
    page: z.number(),
    limit: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
});

export const createUserResponseDataSchema = z.object({ user: userResponseSchema });
