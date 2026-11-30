import type { NextFunction, Request, Response } from "express";
import { ACCESS_MATRIX, type Permission } from "@/shared/constants/permissions.js";
import type { UserRole } from "@/shared/constants/roles.js";
import { AppError } from "@/shared/utils/app-error.js";

const FORBIDDEN_MESSAGE = "You do not have permission to access this resource";

/**
 * Hanya mengizinkan role yang disebutkan. Harus dipasang SETELAH
 * `authenticate` (yang mengisi `req.user` dengan role dari database).
 *
 * - Belum terautentikasi            -> 401
 * - Terautentikasi, role tak berhak -> 403 Forbidden
 */
export function authorizeRoles(...allowedRoles: readonly UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      throw new AppError(401, "Authentication required");
    }

    if (!allowedRoles.includes(req.user.role)) {
      throw new AppError(403, FORBIDDEN_MESSAGE);
    }

    next();
  };
}

/** Sama seperti `authorizeRoles`, tetapi daftar role diambil dari `ACCESS_MATRIX`. */
export function authorize(permission: Permission) {
  return authorizeRoles(...ACCESS_MATRIX[permission]);
}
