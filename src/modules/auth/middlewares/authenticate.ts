import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { expireSession, validateSession } from "../services/session.service.js";
import { AppError } from "@/shared/utils/app-error.js";
import { verifyAccessToken } from "../utils/jwt.js";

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
    if (error instanceof jwt.TokenExpiredError) {
      await expireSessionOfToken(token);
      throw new AppError(401, "Token has expired");
    }
    throw new AppError(401, "Invalid token");
  }

  req.user = await validateSession(BigInt(payload.sid), BigInt(payload.sub));
  next();
}

/**
 * An expired JWT is rejected anyway, but its session row would stay `active`
 * forever. Mark it `expired` so the database matches reality. Best effort: the
 * request is rejected with 401 whether or not this succeeds.
 */
async function expireSessionOfToken(token: string): Promise<void> {
  try {
    const { sid, sub } = verifyAccessToken(token, { ignoreExpiration: true });
    await expireSession(BigInt(sid), BigInt(sub));
  } catch {
    // Bad signature/payload or DB error: nothing to clean up.
  }
}
