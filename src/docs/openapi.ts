import { z } from "zod";
import {
  apiResponseSchema,
  errorResponseSchema,
  validationErrorResponseSchema,
} from "@/shared/schemas/common.schema.js";
import {
  loginResponseDataSchema,
  loginSchema,
  meResponseDataSchema,
} from "@/modules/auth/index.js";
import {
  createUserResponseDataSchema,
  createUserSchema,
  userListResponseDataSchema,
} from "@/modules/users/index.js";

/**
 * Spec OpenAPI 3.1 dibangun dari skema zod yang sama dengan yang dipakai
 * `validateBody`, jadi dokumentasi tidak bisa menyimpang dari validasi.
 * OpenAPI 3.1 kompatibel dengan JSON Schema, sehingga hasil
 * `z.toJSONSchema` bisa dipakai langsung.
 */
const json = (schema: z.ZodType, io: "input" | "output" = "output") => {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, {
    target: "draft-2020-12",
    io,
  }) as Record<string, unknown>;
  return rest;
};

const jsonContent = (schema: z.ZodType, io?: "input" | "output") => ({
  "application/json": { schema: json(schema, io) },
});

const activeSessionConflictSchema = z.object({
  message: z.string(),
  data: z.object({
    code: z.literal("SESSION_ALREADY_ACTIVE"),
    activeSession: z.object({
      sessionId: z.string(),
      startedAt: z.string().describe("ISO 8601, UTC"),
      lastActivityAt: z.string().describe("ISO 8601, UTC"),
      expiresAt: z
        .string()
        .describe("ISO 8601, UTC. Lock dilepas pada waktu ini jika sesi idle."),
    }),
  }),
});

const errorResponse = (description: string, schema: z.ZodType = errorResponseSchema) => ({
  description,
  content: jsonContent(schema),
});

const bearerSecurity = [{ bearerAuth: [] }];

export function buildOpenApiDocument() {
  return {
    openapi: "3.1.0",
    info: {
      title: "API POS Ritel Toko Mbah Uti Setro",
      version: "1.0.0",
      description:
        "Semua response memakai format `{ message, data }`. Untuk endpoint " +
        "terproteksi, klik **Authorize** lalu isi token dari `POST /api/auth/login`.",
    },
    servers: [{ url: "/", description: "Server saat ini" }],
    tags: [
      { name: "Health", description: "Status layanan" },
      { name: "Auth", description: "Login, logout, dan sesi" },
      { name: "Users", description: "Manajemen akun pengguna (owner dan admin)" },
    ],
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      },
    },
    paths: {
      "/api/health": {
        get: {
          tags: ["Health"],
          summary: "Cek status backend dan database",
          responses: {
            "200": {
              description: "Backend dan database berjalan",
              content: jsonContent(
                apiResponseSchema(z.object({ database: z.literal("up") })),
              ),
            },
            "503": errorResponse(
              "Database tidak dapat dijangkau",
              z.object({
                message: z.string(),
                data: z.object({ database: z.literal("down") }),
              }),
            ),
          },
        },
      },
      "/api/auth/login": {
        post: {
          tags: ["Auth"],
          summary: "Login",
          description:
            "Membuat sesi baru dan mengembalikan JWT. Akun kasir hanya boleh punya satu sesi aktif; login kedua ditolak dengan 409 sampai sesi pertama logout atau idle melewati batas waktu.",
          requestBody: {
            required: true,
            content: jsonContent(loginSchema, "input"),
          },
          responses: {
            "200": {
              description: "Login berhasil",
              content: jsonContent(apiResponseSchema(loginResponseDataSchema)),
            },
            "400": errorResponse("Validasi gagal", validationErrorResponseSchema),
            "401": errorResponse("Username atau password salah"),
            "403": errorResponse("Akun tidak aktif atau role tidak valid"),
            "409": errorResponse(
              "Akun kasir masih punya sesi aktif di perangkat lain",
              activeSessionConflictSchema,
            ),
          },
        },
      },
      "/api/auth/logout": {
        post: {
          tags: ["Auth"],
          summary: "Logout",
          description:
            "Mengakhiri sesi dari token yang dipakai saja; sesi di perangkat lain tidak terpengaruh.",
          security: bearerSecurity,
          responses: {
            "200": {
              description: "Logout berhasil",
              content: jsonContent(apiResponseSchema(z.object({}))),
            },
            "401": errorResponse("Token tidak ada, tidak valid, atau sesi berakhir"),
            "403": errorResponse("Role tidak memiliki izin"),
          },
        },
      },
      "/api/auth/me": {
        get: {
          tags: ["Auth"],
          summary: "User dan sesi saat ini",
          security: bearerSecurity,
          responses: {
            "200": {
              description: "Data user saat ini",
              content: jsonContent(apiResponseSchema(meResponseDataSchema)),
            },
            "401": errorResponse("Token tidak ada, tidak valid, atau sesi berakhir"),
            "403": errorResponse("Role tidak memiliki izin"),
          },
        },
      },
      "/api/users": {
        get: {
          tags: ["Users"],
          summary: "Daftar pengguna",
          description:
            "Hanya role owner dan admin. Mendukung paginasi (`page`, `limit`), filter `role`, dan pencarian `search` pada username/nama. Hash password tidak pernah dikembalikan.",
          security: bearerSecurity,
          parameters: [
            { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
            {
              name: "limit",
              in: "query",
              schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
            },
            { name: "role", in: "query", schema: { type: "string", enum: ["kasir", "admin", "owner"] } },
            { name: "search", in: "query", schema: { type: "string", maxLength: 100 } },
          ],
          responses: {
            "200": {
              description: "Daftar pengguna",
              content: jsonContent(apiResponseSchema(userListResponseDataSchema)),
            },
            "400": errorResponse("Query tidak valid", validationErrorResponseSchema),
            "401": errorResponse("Token tidak ada, tidak valid, atau sesi berakhir"),
            "403": errorResponse("Role tidak memiliki izin"),
          },
        },
        post: {
          tags: ["Users"],
          summary: "Tambah pengguna",
          description:
            "Hanya role owner dan admin. Username harus unik, password di-hash dengan bcrypt, dan aksi dicatat ke audit trail (`user.create`) dalam transaksi yang sama.",
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: jsonContent(createUserSchema, "input"),
          },
          responses: {
            "201": {
              description: "Pengguna dibuat",
              content: jsonContent(apiResponseSchema(createUserResponseDataSchema)),
            },
            "400": errorResponse("Validasi gagal", validationErrorResponseSchema),
            "401": errorResponse("Token tidak ada, tidak valid, atau sesi berakhir"),
            "403": errorResponse("Role tidak memiliki izin"),
            "409": errorResponse("Username sudah dipakai"),
          },
        },
      },
    },
  } as const;
}
