import type { UserRole } from "@/shared/constants/roles.js";

declare global {
  namespace Express {
    interface AuthUser {
      userId: string;
      username: string;
      role: UserRole;
      sessionId: string;
    }

    interface Request {
      /** Set by the `authenticate` middleware (loaded from the database) */
      user?: AuthUser;
    }
  }
}

export {};
