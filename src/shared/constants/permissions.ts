import { UserRole } from "@/shared/constants/roles.js";

const ALL_ROLES = [UserRole.OWNER, UserRole.ADMIN, UserRole.KASIR] as const;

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
} as const satisfies Record<string, readonly UserRole[]>;

export type Permission = keyof typeof ACCESS_MATRIX;
