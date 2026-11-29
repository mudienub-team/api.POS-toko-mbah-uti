import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { validateSession } from "@/services/session.service.js";
import { AppError } from "@/utils/app-error.js";
import { verifyAccessToken } from "@/utils/jwt.js";

/**
 * Requires a valid `Authorization: Bearer <token>` header whose session is
 * still active in the database. Sets `req.user`.
 */
export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const [scheme, token] = (req.headers.authorization ?? "").split(" ");

  if (scheme?.toLowerCase() !== "bearer" || !token) {
    throw new AppError(401, "Authentication required");
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (error) {
    throw new AppError(
      401,
      error instanceof jwt.TokenExpiredError
        ? "Token has expired"
        : "Invalid token",
    );
  }

  req.user = await validateSession(BigInt(payload.sid), BigInt(payload.sub));
  next();
}
