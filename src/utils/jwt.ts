import jwt, { type SignOptions } from "jsonwebtoken";
import { config } from "@/config/index.js";

const ALGORITHM = "HS256";

export interface AuthTokenPayload {
  /** User id (string, since the DB id is a BigInt) */
  sub: string;
  /** Session id (`user_session.session_id`) this token belongs to */
  sid: string;
}

export function signAccessToken(payload: AuthTokenPayload): string {
  return jwt.sign(payload, config.jwt.secret, {
    algorithm: ALGORITHM,
    expiresIn: config.jwt.expiresIn as SignOptions["expiresIn"],
  });
}

/** Throws jsonwebtoken's TokenExpiredError / JsonWebTokenError when invalid. */
export function verifyAccessToken(token: string): AuthTokenPayload {
  const decoded = jwt.verify(token, config.jwt.secret, {
    algorithms: [ALGORITHM],
  });

  if (
    typeof decoded === "string" ||
    typeof decoded.sub !== "string" ||
    typeof decoded.sid !== "string" ||
    !/^\d+$/.test(decoded.sub) ||
    !/^\d+$/.test(decoded.sid)
  ) {
    throw new jwt.JsonWebTokenError("invalid token payload");
  }

  return { sub: decoded.sub, sid: decoded.sid };
}
