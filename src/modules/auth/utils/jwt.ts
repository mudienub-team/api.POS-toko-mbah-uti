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

/**
 * Throws jsonwebtoken's TokenExpiredError / JsonWebTokenError when invalid.
 * `ignoreExpiration` still checks the signature; it is only meant for finding
 * out which session an already-expired token belonged to.
 */
export function verifyAccessToken(
  token: string,
  { ignoreExpiration = false }: { ignoreExpiration?: boolean } = {},
): AuthTokenPayload {
  const decoded = jwt.verify(token, config.jwt.secret, {
    algorithms: [ALGORITHM],
    ignoreExpiration,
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
