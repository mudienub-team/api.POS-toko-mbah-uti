import { prisma } from "@/config/database.js";
import type { Prisma, UserAccount } from "@/generated/prisma/client.js";
import { AuditAction, recordAudit } from "@/modules/audit/index.js";
import { AppError } from "@/shared/utils/app-error.js";
import { hashPassword } from "@/shared/utils/password.js";
import { AccountStatus } from "../constants/user-status.js";
import type { CreateUserInput, ListUsersQuery } from "../schemas/user.schema.js";

/** Public shape of a user. Never includes `passwordHash`. */
export function toUserDto(user: UserAccount) {
  return {
    userId: user.userId.toString(),
    username: user.username,
    identityData: user.identityData,
    role: user.role,
    accountStatus: user.accountStatus,
  };
}

const USERNAME_TAKEN = "Username is already taken";

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

export async function listUsers({ page, limit, role, search }: ListUsersQuery) {
  const where: Prisma.UserAccountWhereInput = {
    ...(role ? { role } : {}),
    ...(search
      ? {
          OR: [
            { username: { contains: search, mode: "insensitive" } },
            { identityData: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, users] = await Promise.all([
    prisma.userAccount.count({ where }),
    prisma.userAccount.findMany({
      where,
      orderBy: { userId: "asc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  return {
    users: users.map(toUserDto),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

/**
 * Creates a user and writes the audit entry in the same transaction, so a
 * failed audit write rolls the account back (no change without a trace).
 */
export async function createUser(input: CreateUserInput, actorUserId: string) {
  const passwordHash = await hashPassword(input.password);

  try {
    const user = await prisma.$transaction(async (tx) => {
      const existing = await tx.userAccount.findUnique({
        where: { username: input.username },
        select: { userId: true },
      });
      if (existing) {
        throw new AppError(409, USERNAME_TAKEN);
      }

      const created = await tx.userAccount.create({
        data: {
          username: input.username,
          identityData: input.identityData,
          passwordHash,
          role: input.role,
          accountStatus: AccountStatus.ACTIVE,
        },
      });

      await recordAudit(
        {
          actorUserId,
          action: AuditAction.USER_CREATE,
          after: toUserDto(created),
        },
        tx,
      );

      return created;
    });

    return { user: toUserDto(user) };
  } catch (error) {
    // Two concurrent requests can both pass the check above; the UNIQUE
    // constraint on `username` is the real guard.
    if (isUniqueViolation(error)) {
      throw new AppError(409, USERNAME_TAKEN);
    }
    throw error;
  }
}
