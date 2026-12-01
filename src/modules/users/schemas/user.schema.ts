import { z } from "zod";
import { UserRole } from "@/shared/constants/roles.js";
import { userRoleSchema } from "@/modules/auth/index.js";
import { auditReasonSchema } from "@/modules/audit/index.js";
import { AccountStatus } from "../constants/user-status.js";

export const USER_LIST_DEFAULT_LIMIT = 20;
export const USER_LIST_MAX_LIMIT = 100;

// Field rules shared by create and update, so both endpoints validate alike.
const usernameField = z
  .string({ error: "is required" })
  .trim()
  .min(3, "must be at least 3 characters")
  .max(100, "must be at most 100 characters")
  .regex(/^[A-Za-z0-9._-]+$/, "may only contain letters, numbers, '.', '_' and '-'");

const identityDataField = z
  .string({ error: "is required" })
  .trim()
  .min(1, "is required")
  .max(255, "must be at most 255 characters");

const roleField = z.enum(UserRole, { error: "must be one of: kasir, admin, owner" });

export const createUserSchema = z.object({
  username: usernameField,
  identityData: identityDataField,
  // bcrypt only uses the first 72 bytes, so reject anything longer.
  password: z
    .string({ error: "is required" })
    .min(8, "must be at least 8 characters")
    .refine((value) => Buffer.byteLength(value, "utf8") <= 72, {
      message: "must be at most 72 bytes",
    }),
  role: roleField,
});

export type CreateUserInput = z.infer<typeof createUserSchema>;

/** Fields of a user that PATCH /users/:userId may change. */
export const UPDATABLE_USER_FIELDS = ["username", "identityData", "role"] as const;

/**
 * Partial update. Strict on purpose: unknown keys (`passwordHash`,
 * `accountStatus`, `userId`, typos...) are rejected with 400 instead of being
 * silently ignored, so a client never believes something was changed when it
 * was not.
 */
export const updateUserSchema = z
  .strictObject({
    username: usernameField.optional(),
    identityData: identityDataField.optional(),
    role: roleField.optional(),
    /** Optional note stored with the audit entries of this change. */
    reason: auditReasonSchema.optional(),
  })
  .refine((body) => UPDATABLE_USER_FIELDS.some((field) => body[field] !== undefined), {
    message: `at least one of ${UPDATABLE_USER_FIELDS.join(", ")} is required`,
    path: ["body"],
  });

export type UpdateUserInput = z.infer<typeof updateUserSchema>;

/**
 * Body of PATCH /users/:userId/status. Strict, like `updateUserSchema`:
 * unknown keys are rejected instead of silently ignored.
 */
export const updateUserStatusSchema = z.strictObject({
  status: z.enum(AccountStatus, { error: "must be one of: active, inactive" }),
  /** Optional note stored with the audit entry of this change. */
  reason: auditReasonSchema.optional(),
});

export type UpdateUserStatusInput = z.infer<typeof updateUserStatusSchema>;

const MAX_BIGINT = 9223372036854775807n; // user_id is BIGINT in PostgreSQL

export const userIdParamSchema = z.object({
  userId: z
    .string()
    .regex(/^[1-9][0-9]*$/, "must be a positive integer")
    // Zod keeps running checks after the regex fails, and BigInt("abc") throws,
    // so only convert when the value is known to be digits.
    .refine((value) => !/^[1-9][0-9]*$/.test(value) || BigInt(value) <= MAX_BIGINT, "is out of range"),
});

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

export const updateUserResponseDataSchema = z.object({
  user: userResponseSchema,
  changedFields: z
    .array(z.enum(UPDATABLE_USER_FIELDS))
    .describe("Field yang benar-benar berubah. Kosong jika tidak ada perubahan."),
});

export const updateUserStatusResponseDataSchema = z.object({
  user: userResponseSchema,
  changed: z.boolean().describe("False jika status sudah sama (tanpa perubahan dan tanpa audit)."),
  revokedSessions: z
    .number()
    .int()
    .describe("Jumlah sesi aktif yang diakhiri. Selalu 0 saat akun diaktifkan kembali."),
});
