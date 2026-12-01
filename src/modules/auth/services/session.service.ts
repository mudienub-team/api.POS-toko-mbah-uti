import { prisma } from "@/config/database.js";
import type { Prisma } from "@/generated/prisma/client.js";
import { config } from "@/config/index.js";
import { isUserRole } from "@/shared/constants/roles.js";
import { AuthErrorCode } from "../constants/auth-errors.js";
import { SessionStatus } from "../constants/session.js";
import { AppError } from "@/shared/utils/app-error.js";

/**
 * Only touch `last_activity_at` if it is older than this (limits DB writes).
 * Capped at a quarter of the idle timeout so a short, configured timeout can
 * never expire a session that is actually in use.
 */
const ACTIVITY_UPDATE_INTERVAL_MS = Math.min(
  60_000,
  Math.floor(config.session.idleTimeoutMs / 4),
);

const SESSION_INVALID = "Session is no longer valid";
const ACTIVE_SESSION_MESSAGE =
  "This account is already logged in on another device";

// Note: timestamps are always set from the application (UTC), never from the
// database default, so comparisons are not affected by the DB timezone.

/** Creates one session row per login; a user may have many active sessions. */
export async function createSession(userId: bigint): Promise<bigint> {
  const now = new Date();
  const session = await prisma.userSession.create({
    data: {
      userId,
      sessionStatus: SessionStatus.ACTIVE,
      startedAt: now,
      lastActivityAt: now,
    },
    select: { sessionId: true },
  });
  return session.sessionId;
}

/**
 * Creates the one allowed active session of a single-session account (kasir).
 *
 * - A still-active session blocks the login: throws 409 with its details.
 * - A session that already passed the idle timeout is expired first, so an
 *   abandoned session (closed browser, dead device) never locks the user out.
 * - The `locked_user_id` UNIQUE constraint is the real guard: if two logins
 *   race past the check above, the database rejects the loser and it gets the
 *   same 409.
 */
export async function createExclusiveSession(userId: bigint): Promise<bigint> {
  // Second attempt covers the rare case where the blocking session ends
  // between our check and our insert.
  for (let attempt = 0; attempt < 2; attempt++) {
    const blocking = await findBlockingSession(userId);
    if (blocking) {
      throw activeSessionConflict(blocking);
    }

    try {
      const now = new Date();
      const session = await prisma.userSession.create({
        data: {
          userId,
          lockedUserId: userId,
          sessionStatus: SessionStatus.ACTIVE,
          startedAt: now,
          lastActivityAt: now,
        },
        select: { sessionId: true },
      });
      return session.sessionId;
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
      // Lost the race to another login: loop to report the winner (or retry).
    }
  }

  const winner = await findBlockingSession(userId);
  if (winner) {
    throw activeSessionConflict(winner);
  }
  throw new AppError(409, ACTIVE_SESSION_MESSAGE, {
    code: AuthErrorCode.SESSION_ALREADY_ACTIVE,
  });
}

interface ActiveSessionRow {
  sessionId: bigint;
  startedAt: Date;
  lastActivityAt: Date | null;
}

/**
 * Returns the user's live active session, or null. An active row that is
 * already past the idle timeout is expired on the spot (releasing its lock).
 */
async function findBlockingSession(
  userId: bigint,
): Promise<ActiveSessionRow | null> {
  const active = await prisma.userSession.findFirst({
    where: { userId, sessionStatus: SessionStatus.ACTIVE, endedAt: null },
    orderBy: { sessionId: "desc" },
    select: { sessionId: true, startedAt: true, lastActivityAt: true },
  });

  if (!active) {
    return null;
  }

  if (isIdleExpired(active, Date.now())) {
    await closeSession(active.sessionId, SessionStatus.EXPIRED);
    return null;
  }

  return active;
}

function activeSessionConflict(session: ActiveSessionRow): AppError {
  const lastActivityAt = session.lastActivityAt ?? session.startedAt;
  return new AppError(409, ACTIVE_SESSION_MESSAGE, {
    code: AuthErrorCode.SESSION_ALREADY_ACTIVE,
    activeSession: {
      sessionId: session.sessionId.toString(),
      startedAt: session.startedAt.toISOString(),
      lastActivityAt: lastActivityAt.toISOString(),
      // When the lock is released if the other device goes idle.
      expiresAt: new Date(
        lastActivityAt.getTime() + config.session.idleTimeoutMs,
      ).toISOString(),
    },
  });
}

/** Prisma "unique constraint failed" (checked by code, no client import needed). */
function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === "P2002"
  );
}

function isIdleExpired(
  session: { startedAt: Date; lastActivityAt: Date | null },
  now: number,
): boolean {
  const lastSeen = (session.lastActivityAt ?? session.startedAt).getTime();
  return now - lastSeen > config.session.idleTimeoutMs;
}

/**
 * Checks that the session behind a (cryptographically valid) token is still
 * usable, refreshes its activity time, and returns the current user data.
 * Throws a 401 AppError otherwise.
 */
export async function validateSession(
  sessionId: bigint,
  userId: bigint,
): Promise<Express.AuthUser> {
  const session = await prisma.userSession.findUnique({
    where: { sessionId },
    select: {
      userId: true,
      sessionStatus: true,
      startedAt: true,
      lastActivityAt: true,
      endedAt: true,
      user: {
        select: { username: true, role: true, accountStatus: true },
      },
    },
  });

  if (
    !session ||
    session.userId !== userId ||
    session.sessionStatus !== SessionStatus.ACTIVE ||
    session.endedAt !== null
  ) {
    throw new AppError(401, SESSION_INVALID);
  }

  const now = Date.now();
  const lastSeen = (session.lastActivityAt ?? session.startedAt).getTime();

  if (isIdleExpired(session, now)) {
    await closeSession(sessionId, SessionStatus.EXPIRED);
    throw new AppError(401, SESSION_INVALID);
  }

  // Deactivating an account (or breaking its role) cuts off all its sessions.
  if (
    session.user.accountStatus.toLowerCase() !== "active" ||
    !isUserRole(session.user.role)
  ) {
    throw new AppError(401, SESSION_INVALID);
  }

  if (now - lastSeen > ACTIVITY_UPDATE_INTERVAL_MS) {
    await prisma.userSession.updateMany({
      where: { sessionId, sessionStatus: SessionStatus.ACTIVE },
      data: { lastActivityAt: new Date(now) },
    });
  }

  return {
    userId: userId.toString(),
    username: session.user.username,
    role: session.user.role,
    sessionId: sessionId.toString(),
  };
}

/** Ends one session (logout). Idempotent. */
export async function endSession(sessionId: bigint): Promise<void> {
  await closeSession(sessionId, SessionStatus.ENDED);
}

/** Marks a session of this user expired (its token ran out). Idempotent. */
export async function expireSession(
  sessionId: bigint,
  userId: bigint,
): Promise<void> {
  await closeSession(sessionId, SessionStatus.EXPIRED, userId);
}

async function closeSession(
  sessionId: bigint,
  status: SessionStatus.ENDED | SessionStatus.EXPIRED,
  userId?: bigint,
): Promise<void> {
  await prisma.userSession.updateMany({
    where: {
      sessionId,
      sessionStatus: SessionStatus.ACTIVE,
      ...(userId !== undefined && { userId }),
    },
    // Clearing `lockedUserId` releases the single-session lock, so every way
    // a session ends (logout, idle timeout, token expiry) frees the account.
    data: { sessionStatus: status, endedAt: new Date(), lockedUserId: null },
  });
}

/**
 * Ends every active session of a user because the account was deactivated.
 * Returns how many sessions were ended.
 *
 * Pass the `tx` of `prisma.$transaction(...)` so the sessions end atomically
 * with the status change. Clearing `lockedUserId` releases the single-session
 * lock, so a kasir is not left locked out after being re-activated.
 */
export async function revokeUserSessions(
  userId: bigint,
  db: Pick<Prisma.TransactionClient, "userSession"> = prisma,
): Promise<number> {
  const { count } = await db.userSession.updateMany({
    where: { userId, sessionStatus: SessionStatus.ACTIVE },
    data: {
      sessionStatus: SessionStatus.REVOKED,
      endedAt: new Date(),
      lockedUserId: null,
    },
  });
  return count;
}
