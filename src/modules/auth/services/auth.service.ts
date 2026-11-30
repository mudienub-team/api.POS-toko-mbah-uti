import { prisma } from "@/config/database.js";
import { config } from "@/config/index.js";
import { isUserRole } from "@/shared/constants/roles.js";
import type { LoginInput } from "../schemas/auth.schema.js";
import { AppError } from "@/shared/utils/app-error.js";
import { createExclusiveSession, createSession } from "./session.service.js";
import { isSingleSessionRole } from "../constants/session.js";
import { signAccessToken } from "../utils/jwt.js";
import { comparePassword, hashPassword } from "@/shared/utils/password.js";

// Value of `user_account.account_status` that is allowed to log in.
const ACTIVE_STATUS = "active";

// Compared against when the username doesn't exist, so response time doesn't
// reveal which usernames are registered.
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= hashPassword("not-a-real-password"));

export async function login({ username, password }: LoginInput) {
  const user = await prisma.userAccount.findUnique({ where: { username } });

  const passwordOk = await comparePassword(
    password,
    user?.passwordHash ?? (await getDummyHash()),
  );

  if (!user || !passwordOk) {
    throw new AppError(401, "Invalid username or password");
  }

  if (user.accountStatus.toLowerCase() !== ACTIVE_STATUS) {
    throw new AppError(403, "Account is not active");
  }

  if (!isUserRole(user.role)) {
    throw new AppError(403, "Account has no valid role");
  }

  const userId = user.userId.toString();

  // Kasir accounts are limited to one active session (409 if one exists).
  // Other roles get their own session per login, so they can be logged in on
  // several devices at once and each can be ended independently.
  const sessionId = isSingleSessionRole(user.role)
    ? await createExclusiveSession(user.userId)
    : await createSession(user.userId);

  const token = signAccessToken({ sub: userId, sid: sessionId.toString() });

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
