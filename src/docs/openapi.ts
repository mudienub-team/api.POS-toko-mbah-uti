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
  updateUserResponseDataSchema,
  updateUserSchema,
  updateUserStatusResponseDataSchema,
  updateUserStatusSchema,
  userListResponseDataSchema,
} from "@/modules/users/index.js";
import {
  approvePriceRequestSchema,
  createBarcodeSchema,
  generateBarcodeSchema,
  printLabelsSchema,
  replaceBarcodeSchema,
  createBatchSchema,
  createPriceRequestSchema,
  createProductSchema,
  createVariantSchema,
  rejectPriceRequestSchema,
  replaceProductSchema,
  updateBarcodeSchema,
  updateBatchSchema,
  updateBatchTrackingSchema,
  updateProductSchema,
  updateStatusSchema,
  updateVariantSchema,
} from "@/modules/products/index.js";
import {
  createSupplierSchema,
  replaceSupplierSchema,
  updateSupplierSchema,
  updateSupplierStatusSchema,
} from "@/modules/suppliers/index.js";
import {
  createBrandSchema,
  createCategorySchema,
  updateBrandSchema,
  updateCategorySchema,
} from "@/modules/catalog/index.js";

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

const operation = (tag: string, summary: string, path: string, body?: z.ZodType, success = "200") => ({
  tags: [tag],
  summary,
  security: bearerSecurity,
  parameters: [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({
    name,
    in: "path",
    required: true,
    schema: { type: "string" },
  })),
  ...(body ? { requestBody: { required: true, content: jsonContent(body, "input") } } : {}),
  responses: {
    [success]: { description: "Berhasil" },
    "400": errorResponse("Validasi gagal", validationErrorResponseSchema),
    "401": errorResponse("Token tidak ada, tidak valid, atau sesi berakhir"),
    "403": errorResponse("Role tidak memiliki izin"),
    "404": errorResponse("Data tidak ditemukan"),
    "409": errorResponse("Konflik data"),
  },
});

const listParameters = (names: string[]) =>
  names.map((name) => ({ name, in: "query", schema: { type: "string" } }));

function productPaths() {
  const P = "Products";
  const R = "Price Change Requests";
  const item = "/api/products/{productId}";
  const variant = `${item}/variants/{variantId}`;
  const requests = "/api/price-change-requests";
  return {
    "/api/products": {
      get: {
        ...operation(P, "Daftar produk (cari dan filter)", "/api/products"),
        parameters: listParameters(["page", "limit", "search", "categoryId", "brandId", "status"]),
      },
      post: operation(P, "Tambah produk beserta varian (admin)", "/api/products", createProductSchema, "201"),
    },
    [item]: {
      get: operation(P, "Detail produk", item),
      put: operation(P, "Ganti atribut produk (admin)", item, replaceProductSchema),
      patch: operation(P, "Ubah atribut produk (admin)", item, updateProductSchema),
    },
    [`${item}/status`]: {
      patch: operation(P, "Aktif/nonaktifkan produk (admin)", item, updateStatusSchema),
    },
    [`${item}/variants`]: {
      post: operation(P, "Tambah varian (admin)", item, createVariantSchema, "201"),
    },
    [variant]: {
      patch: operation(P, "Ubah varian tanpa harga jual (admin)", variant, updateVariantSchema),
    },
    [`${variant}/status`]: {
      patch: operation(P, "Aktif/nonaktifkan varian (admin)", variant, updateStatusSchema),
    },
    [requests]: {
      get: {
        ...operation(R, "Riwayat pengajuan harga (owner, admin)", requests),
        parameters: listParameters(["page", "limit", "status", "variantId"]),
      },
      post: operation(R, "Ajukan perubahan harga jual (admin)", requests, createPriceRequestSchema, "202"),
    },
    [`${requests}/{requestId}/approve`]: {
      patch: operation(R, "Setujui (owner)", `${requests}/{requestId}`, approvePriceRequestSchema),
    },
    [`${requests}/{requestId}/reject`]: {
      patch: operation(R, "Tolak (owner)", `${requests}/{requestId}`, rejectPriceRequestSchema),
    },
  };
}

function batchPaths() {
  const B = "Batches";
  const product = "/api/products/{productId}";
  const collection = `${product}/variants/{variantId}/batches`;
  const item = `${collection}/{batchId}`;
  return {
    [`${product}/batch-tracking`]: {
      patch: operation(B, "Aktif/nonaktifkan pelacakan batch (admin)", product, updateBatchTrackingSchema),
    },
    [collection]: {
      get: {
        ...operation(B, "Daftar batch varian", collection),
        parameters: [
          ...operation(B, "", collection).parameters,
          ...listParameters(["page", "limit", "status"]),
        ],
      },
      post: operation(B, "Tambah batch (admin)", collection, createBatchSchema, "201"),
    },
    [item]: {
      get: operation(B, "Detail batch", item),
      put: operation(B, "Ganti atribut batch (admin)", item, createBatchSchema),
      patch: operation(B, "Ubah atau nonaktifkan batch (admin)", item, updateBatchSchema),
    },
  };
}

function barcodePaths() {
  const B = "Barcodes";
  const lookup = "/api/products/barcode/{barcodeValue}";
  const collection = "/api/products/{productId}/variants/{variantId}/barcodes";
  const item = `${collection}/{barcodeId}`;
  return {
    [lookup]: { get: operation(B, "Cari produk/varian dari hasil scan", lookup) },
    [collection]: {
      get: operation(B, "Daftar barcode varian", collection),
      post: operation(B, "Daftarkan barcode (admin)", collection, createBarcodeSchema, "201"),
    },
    [`${collection}/generate`]: {
      post: operation(
        B,
        "Generate barcode internal EAN-13 (admin); 200 jika sudah ada",
        `${collection}/generate`,
        generateBarcodeSchema,
        "201",
      ),
    },
    "/api/products/barcode-labels": {
      post: operation(
        B,
        "Payload cetak label SVG (owner, admin)",
        "/api/products/barcode-labels",
        printLabelsSchema,
      ),
    },
    [item]: {
      put: operation(B, "Ganti barcode (admin)", item, replaceBarcodeSchema),
      patch: operation(B, "Ubah barcode (admin)", item, updateBarcodeSchema),
    },
  };
}

function supplierPaths() {
  const S = "Suppliers";
  const collection = "/api/suppliers";
  const item = `${collection}/{supplierId}`;
  return {
    [collection]: {
      get: {
        ...operation(S, "Daftar supplier (owner, admin)", collection),
        parameters: listParameters(["page", "limit", "search", "supplierType", "status", "variantId"]),
      },
      post: operation(S, "Tambah supplier (admin)", collection, createSupplierSchema, "201"),
    },
    [item]: {
      get: operation(S, "Detail supplier beserta produk dipasok", item),
      put: operation(S, "Ganti data supplier (admin)", item, replaceSupplierSchema),
      patch: operation(S, "Ubah data supplier (admin)", item, updateSupplierSchema),
    },
    [`${item}/status`]: {
      patch: operation(
        S,
        "Nonaktifkan atau aktifkan supplier (admin)",
        `${item}/status`,
        updateSupplierStatusSchema,
      ),
    },
  };
}

function catalogPaths(tag: string, path: string, create: z.ZodType, update: z.ZodType) {
  const item = `${path}/{id}`;
  return {
    [path]: {
      get: {
        ...operation(tag, "Daftar (semua role)", path),
        parameters: listParameters(["page", "limit", "search"]),
      },
      post: operation(tag, "Tambah (admin)", path, create, "201"),
    },
    [item]: {
      get: operation(tag, "Detail (semua role)", item),
      put: operation(tag, "Ubah nama (admin)", item, update),
      patch: operation(tag, "Ubah nama (admin)", item, update),
    },
  };
}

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
      ...productPaths(),
      ...batchPaths(),
      ...barcodePaths(),
      ...supplierPaths(),
      ...catalogPaths("Categories", "/api/categories", createCategorySchema, updateCategorySchema),
      ...catalogPaths("Brands", "/api/brands", createBrandSchema, updateBrandSchema),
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
      "/api/users/{userId}": {
        patch: {
          tags: ["Users"],
          summary: "Ubah data dan role pengguna",
          description:
            "Update parsial: kirim hanya field yang ingin diubah (`username`, `identityData`, `role`), minimal satu. Field lain ditolak 400. " +
            "Mengirim nilai yang sama dengan nilai saat ini tidak dianggap perubahan (200, `changedFields` kosong, tanpa audit). " +
            "Hanya role owner dan admin. Aturan tambahan: hanya owner yang boleh mengubah akun owner atau memberi role owner, dan tidak ada yang boleh mengubah role-nya sendiri (403). " +
            "Setiap perubahan dicatat ke audit trail dalam transaksi yang sama: perubahan role sebagai `user.role_change`, perubahan username/identityData sebagai `user.update`. " +
            "Keduanya menyimpan `userId` serta nilai sebelum dan sesudah field yang berubah, dan `reason` bila diisi. Jika audit gagal, perubahan dibatalkan. " +
            "Role baru berlaku pada request berikutnya karena role dibaca dari database di setiap request.",
          security: bearerSecurity,
          parameters: [
            {
              name: "userId",
              in: "path",
              required: true,
              schema: { type: "string", pattern: "^[1-9][0-9]*$" },
            },
          ],
          requestBody: {
            required: true,
            content: jsonContent(updateUserSchema, "input"),
          },
          responses: {
            "200": {
              description: "Pengguna diubah (atau tidak ada perubahan)",
              content: jsonContent(apiResponseSchema(updateUserResponseDataSchema)),
            },
            "400": errorResponse("Validasi gagal", validationErrorResponseSchema),
            "401": errorResponse("Token tidak ada, tidak valid, atau sesi berakhir"),
            "403": errorResponse(
              "Role tidak memiliki izin, atau melanggar aturan role (akun owner oleh non-owner, memberi role owner oleh non-owner, mengubah role sendiri)",
            ),
            "404": errorResponse("Pengguna tidak ditemukan"),
            "409": errorResponse(
              "Username sudah dipakai, atau akun diubah request lain secara bersamaan (ulangi request)",
            ),
          },
        },
      },
      "/api/users/{userId}/status": {
        patch: {
          tags: ["Users"],
          summary: "Aktifkan / nonaktifkan akun (soft disable)",
          description:
            "Mengubah `account_status` menjadi `active` atau `inactive` tanpa menghapus record. " +
            "Saat dinonaktifkan, semua sesi aktif akun itu diakhiri (`session_status = revoked`, lock single-session kasir dilepas) sehingga token yang beredar langsung ditolak 401, " +
            "dan login ditolak 403 sampai akun diaktifkan lagi. Mengaktifkan kembali tidak menghidupkan sesi lama; user harus login ulang. " +
            "Perubahan status, penutupan sesi, dan catatan audit `user.status_change` (nilai sebelum/sesudah, jumlah sesi yang diakhiri, dan `reason` bila diisi) berjalan dalam satu transaksi: jika salah satu gagal, semuanya dibatalkan. " +
            "Mengirim status yang sama dengan saat ini bukan perubahan (200, `changed: false`, tanpa audit). " +
            "Hanya role owner dan admin. Aturan tambahan (403): tidak boleh mengubah status akun sendiri, dan hanya owner yang boleh mengubah akun owner.",
          security: bearerSecurity,
          parameters: [
            {
              name: "userId",
              in: "path",
              required: true,
              schema: { type: "string", pattern: "^[1-9][0-9]*$" },
            },
          ],
          requestBody: {
            required: true,
            content: jsonContent(updateUserStatusSchema, "input"),
          },
          responses: {
            "200": {
              description: "Status diubah (atau sudah sama)",
              content: jsonContent(apiResponseSchema(updateUserStatusResponseDataSchema)),
            },
            "400": errorResponse("Validasi gagal", validationErrorResponseSchema),
            "401": errorResponse("Token tidak ada, tidak valid, atau sesi berakhir"),
            "403": errorResponse(
              "Role tidak memiliki izin, mengubah status akun sendiri, atau akun owner diubah oleh non-owner",
            ),
            "404": errorResponse("Pengguna tidak ditemukan"),
            "409": errorResponse(
              "Akun diubah request lain secara bersamaan (ulangi request)",
            ),
          },
        },
      },
    },
  } as const;
}
