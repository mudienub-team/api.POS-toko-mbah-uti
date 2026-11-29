import { z } from "zod";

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
