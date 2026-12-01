import { prisma } from "@/config/database.js";
import type { Prisma, UserAccount } from "@/generated/prisma/client.js";
import { AuditAction, recordAudit } from "@/modules/audit/index.js";
import { UserRole } from "@/shared/constants/roles.js";
import { AppError } from "@/shared/utils/app-error.js";
import { hashPassword } from "@/shared/utils/password.js";
import { AccountStatus } from "../constants/user-status.js";
import {
  UPDATABLE_USER_FIELDS,
  type CreateUserInput,
  type ListUsersQuery,
  type UpdateUserInput,
} from "../schemas/user.schema.js";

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

type UpdatableField = (typeof UPDATABLE_USER_FIELDS)[number];
type UserChanges = Partial<Record<UpdatableField, string>>;

const USER_NOT_FOUND = "User not found";
const USER_CONCURRENT_UPDATE =
  "User was changed by another request, please retry";

/**
 * Fields whose value really differs from the stored one. Sending the current
 * value again is not a change: it produces no write and no audit entry.
 */
function diffUser(current: UserAccount, input: UpdateUserInput): UserChanges {
  const changes: UserChanges = {};
  for (const field of UPDATABLE_USER_FIELDS) {
    const next = input[field];
    if (next !== undefined && next !== current[field]) {
      changes[field] = next;
    }
  }
  return changes;
}

/** Subset of `source` limited to `fields`, tagged with the user id. */
function snapshot(
  userId: bigint,
  source: Pick<UserAccount, UpdatableField>,
  fields: readonly UpdatableField[],
) {
  const picked: Record<string, string> = { userId: userId.toString() };
  for (const field of fields) {
    picked[field] = source[field];
  }
  return picked;
}

/**
 * Role rules that sit on top of the endpoint permission (owner/admin):
 *
 * - Only an owner may modify an owner account or hand out the owner role, so
 *   an admin cannot promote themselves or take over the shop.
 * - Nobody may change their own role (no self-promotion, and an owner cannot
 *   demote themselves into a state where nobody can manage owners).
 */
function assertMayModify(
  actor: Express.AuthUser,
  target: UserAccount,
  input: UpdateUserInput,
  changes: UserChanges,
): void {
  if (actor.role !== UserRole.OWNER) {
    if (target.role === UserRole.OWNER) {
      throw new AppError(403, "Only an owner can modify an owner account");
    }
    if (input.role === UserRole.OWNER) {
      throw new AppError(403, "Only an owner can assign the owner role");
    }
  }

  if (changes.role !== undefined && actor.userId === target.userId.toString()) {
    throw new AppError(403, "You cannot change your own role");
  }
}

/**
 * Updates username / identityData / role of an account (partial update).
 *
 * Everything happens in one transaction: the change, and one audit entry per
 * kind of change, so a failed audit write rolls the update back.
 *
 * - `user.role_change` is written when the role changed;
 * - `user.update` is written when username/identityData changed;
 * - both carry the user id plus the before/after value of the changed fields
 *   only, and the optional `reason`.
 *
 * The UPDATE is a compare-and-swap on the values that were read: if another
 * request changed the account in between, nothing is written (409) instead of
 * silently overwriting it and logging a wrong "before" value.
 */
export async function updateUser(
  targetUserId: bigint,
  input: UpdateUserInput,
  actor: Express.AuthUser,
) {
  try {
    return await prisma.$transaction(async (tx) => {
      const target = await tx.userAccount.findUnique({
        where: { userId: targetUserId },
      });
      if (!target) {
        throw new AppError(404, USER_NOT_FOUND);
      }

      const changes = diffUser(target, input);
      assertMayModify(actor, target, input, changes);

      const changedFields = UPDATABLE_USER_FIELDS.filter(
        (field) => changes[field] !== undefined,
      );
      if (changedFields.length === 0) {
        return { user: toUserDto(target), changedFields };
      }

      if (changes.username !== undefined) {
        const taken = await tx.userAccount.findUnique({
          where: { username: changes.username },
          select: { userId: true },
        });
        if (taken) {
          throw new AppError(409, USERNAME_TAKEN);
        }
      }

      const written = await tx.userAccount.updateMany({
        where: {
          userId: targetUserId,
          username: target.username,
          identityData: target.identityData,
          role: target.role,
        },
        data: changes,
      });
      if (written.count !== 1) {
        throw new AppError(409, USER_CONCURRENT_UPDATE);
      }
      const updated: UserAccount = { ...target, ...changes };

      const dataFields = changedFields.filter((field) => field !== "role");
      const auditBase = { actorUserId: actor.userId, reason: input.reason };

      if (dataFields.length > 0) {
        await recordAudit(
          {
            ...auditBase,
            action: AuditAction.USER_UPDATE,
            before: snapshot(targetUserId, target, dataFields),
            after: snapshot(targetUserId, updated, dataFields),
          },
          tx,
        );
      }
      if (changes.role !== undefined) {
        await recordAudit(
          {
            ...auditBase,
            action: AuditAction.USER_ROLE_CHANGE,
            before: snapshot(targetUserId, target, ["role"]),
            after: snapshot(targetUserId, updated, ["role"]),
          },
          tx,
        );
      }

      return { user: toUserDto(updated), changedFields };
    });
  } catch (error) {
    // The check above can be passed by two concurrent requests; the UNIQUE
    // constraint on `username` is the real guard.
    if (isUniqueViolation(error)) {
      throw new AppError(409, USERNAME_TAKEN);
    }
    throw error;
  }
}
