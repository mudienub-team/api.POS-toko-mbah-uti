import { prisma } from "@/config/database.js";
import { config } from "@/config/index.js";
import { UserRole } from "@/shared/constants/roles.js";
import { hashPassword } from "@/shared/utils/password.js";

/** One development user per role. Username = role name. */
export const DEV_USERS = [
  { username: "kasir", identityData: "Kasir Dev", role: UserRole.KASIR },
  { username: "admin", identityData: "Admin Dev", role: UserRole.ADMIN },
  { username: "owner", identityData: "Owner Dev", role: UserRole.OWNER },
] as const;

export const DEFAULT_SEED_PASSWORD = "password123";

/**
 * Idempotent: re-running resets these users' password/role/status.
 * Refuses to run in production.
 */
export async function seedUsers(
  password = process.env.SEED_PASSWORD || DEFAULT_SEED_PASSWORD,
): Promise<void> {
  if (config.isProduction) {
    throw new Error("Refusing to seed development users in production.");
  }

  const passwordHash = await hashPassword(password);

  for (const user of DEV_USERS) {
    const data = {
      identityData: user.identityData,
      passwordHash,
      role: user.role,
      accountStatus: "active",
    };

    await prisma.userAccount.upsert({
      where: { username: user.username },
      update: data,
      create: { username: user.username, ...data },
    });
  }
}
