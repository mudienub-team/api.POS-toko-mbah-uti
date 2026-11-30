import { z } from "zod";
import { UserRole } from "@/shared/constants/roles.js";

export const loginSchema = z.object({
  username: z
    .string({ error: "is required" })
    .trim()
    .min(1, "is required")
    .max(100, "must be at most 100 characters"),
  // bcrypt only uses the first 72 bytes, so reject anything longer.
  password: z
    .string({ error: "is required" })
    .min(1, "is required")
    .max(72, "must be at most 72 characters"),
});

export type LoginInput = z.infer<typeof loginSchema>;

// --- Response (dipakai untuk dokumentasi API; lihat src/docs/openapi.ts) ---

export const userRoleSchema = z.enum(UserRole);

export const loginResponseDataSchema = z.object({
  token: z.string().describe("JWT access token"),
  tokenType: z.literal("Bearer"),
  expiresIn: z.string().describe('Masa berlaku token, mis. "1d"'),
  user: z.object({
    userId: z.string(),
    username: z.string(),
    identityData: z.string(),
    role: userRoleSchema,
  }),
});

export const meResponseDataSchema = z.object({
  userId: z.string(),
  username: z.string(),
  role: userRoleSchema,
  sessionId: z.string(),
});
