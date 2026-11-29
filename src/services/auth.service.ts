import { prisma } from "@/config/database.js";
import { config } from "@/config/index.js";
import { AuthErrorCode } from "@/constants/auth-errors.js";
import { isUserRole } from "@/constants/roles.js";
import type { LoginInput } from "@/schemas/auth.schema.js";
import { AppError } from "@/utils/app-error.js";
import { createSession } from "@/services/session.service.js";
import { signAccessToken } from "@/utils/jwt.js";
import { logger } from "@/utils/logger.js";
import { comparePassword, hashPassword } from "@/utils/password.js";

// Value of `user_account.account_status` that is allowed to log in.
const ACTIVE_STATUS = "active";

// Compared against when the username doesn't exist, so response time doesn't
// reveal which usernames are registered.
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= hashPassword("not-a-real-password"));

export interface LoginContext {
  /** Client IP, recorded in the login attempt log. */
  ip?: string;
}

export async function login(
  { username, password }: LoginInput,
  { ip }: LoginContext = {},
) {
  const user = await prisma.userAccount.findUnique({ where: { username } });

  const passwordOk = await comparePassword(
    password,
    user?.passwordHash ?? (await getDummyHash()),
  );

  if (!user || !passwordOk) {
    // The log distinguishes the two cases; the response must not.
    logger.warn("auth.login.failed", {
      username,
      ip,
      reason: user ? "wrong_password" : "unknown_user",
    });
    throw new AppError(401, "Invalid username or password", {
      code: AuthErrorCode.INVALID_CREDENTIALS,
    });
  }

  // Only reached with correct credentials, so this does not reveal whether a
  // username exists to someone who is merely guessing.
  if (user.accountStatus.toLowerCase() !== ACTIVE_STATUS) {
    logger.warn("auth.login.rejected", {
      username,
      ip,
      userId: user.userId.toString(),
      reason: "account_inactive",
      accountStatus: user.accountStatus,
    });
    throw new AppError(403, "Account is not active", {
      code: AuthErrorCode.ACCOUNT_INACTIVE,
    });
  }

  if (!isUserRole(user.role)) {
    logger.warn("auth.login.rejected", {
      username,
      ip,
      userId: user.userId.toString(),
      reason: "invalid_role",
    });
    throw new AppError(403, "Account has no valid role", {
      code: AuthErrorCode.ACCOUNT_ROLE_INVALID,
    });
  }

  const userId = user.userId.toString();

  // Every login gets its own session, so one user can be logged in on several
  // devices at once and each can be ended independently.
  const sessionId = await createSession(user.userId);

  const token = signAccessToken({ sub: userId, sid: sessionId.toString() });

  logger.info("auth.login.success", {
    username,
    ip,
    userId,
    sessionId: sessionId.toString(),
  });

  return {
    token,
    tokenType: "Bearer",
    expiresIn: config.jwt.expiresIn,
    user: {
      userId,
      username: user.username,
      identityData: user.identityData,
      role: user.role,
    },
  };
}
