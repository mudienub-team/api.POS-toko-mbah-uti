import { prisma } from "@/config/database.js";
import { config } from "@/config/index.js";
import { isUserRole } from "@/shared/constants/roles.js";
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

  if (now - lastSeen > config.session.idleTimeoutMs) {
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
    data: { sessionStatus: status, endedAt: new Date() },
  });
}
