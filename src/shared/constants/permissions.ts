import { UserRole } from "@/shared/constants/roles.js";

const ALL_ROLES = [UserRole.OWNER, UserRole.ADMIN, UserRole.KASIR] as const;
const OWNER_AND_ADMIN = [UserRole.OWNER, UserRole.ADMIN] as const;

/**
 * Matriks hak akses: satu-satunya tempat yang menentukan role mana yang boleh
 * mengakses suatu endpoint. Key = nama izin (`<resource>:<aksi>`), value =
 * daftar role yang diizinkan. Role yang tidak tercantum ditolak (HTTP 403).
 *
 * Saat menambah endpoint baru: tambahkan izinnya di sini, lalu pasang
 * `authenticate, authorize("<izin>")` pada route-nya.
 *
 * Catatan: `POST /auth/login` sengaja tidak ada di sini karena publik
 * (belum ada role sebelum login).
 */
export const ACCESS_MATRIX = {
  "auth:logout": ALL_ROLES,
  "auth:me": ALL_ROLES,
  "users:list": OWNER_AND_ADMIN,
  "users:create": OWNER_AND_ADMIN,
  "users:update": OWNER_AND_ADMIN,
  "users:update-status": OWNER_AND_ADMIN,
  // Category and brand master data.
  "catalog:read": ALL_ROLES,
  "catalog:create": [UserRole.ADMIN],
  "catalog:update": [UserRole.ADMIN],
  "catalog:delete": [],
  "products:read": ALL_ROLES,
  "products:create": [UserRole.ADMIN],
  "products:update": [UserRole.ADMIN],
  "products:update-status": [UserRole.ADMIN],
  // Nobody may hard-delete: products are only soft-disabled.
  "products:delete": [],
  "batches:read": ALL_ROLES,
  "batches:create": [UserRole.ADMIN],
  "batches:update": [UserRole.ADMIN],
  // Batches are only soft-disabled, like products.
  "batches:delete": [],
  "barcodes:read": ALL_ROLES,
  "barcodes:create": [UserRole.ADMIN],
  "barcodes:update": [UserRole.ADMIN],
  "barcodes:delete": [],
  "barcodes:print": OWNER_AND_ADMIN,
  // Supplier data contains purchase prices, so cashiers have no access.
  "suppliers:read": OWNER_AND_ADMIN,
  "suppliers:create": [UserRole.ADMIN],
  "suppliers:update": [UserRole.ADMIN],
  "suppliers:update-status": [UserRole.ADMIN],
  // Suppliers are only soft-disabled, like products.
  "suppliers:delete": [],
  "price-requests:list": OWNER_AND_ADMIN,
  "price-requests:create": [UserRole.ADMIN],
  "price-requests:review": [UserRole.OWNER],
} as const satisfies Record<string, readonly UserRole[]>;

export type Permission = keyof typeof ACCESS_MATRIX;
