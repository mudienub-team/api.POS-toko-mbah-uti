import type { Request, Response } from "express";
import * as authService from "../services/auth.service.js";
import * as sessionService from "../services/session.service.js";
import { sendSuccess } from "@/shared/utils/response.js";

export async function login(req: Request, res: Response): Promise<void> {
  const data = await authService.login(req.body);
  sendSuccess(res, data, "Login successful");
}

/**
 * Ends the session behind the token used for this request. Only that session
 * is ended; the user's sessions on other devices are not affected.
 */
export async function logout(req: Request, res: Response): Promise<void> {
  await sessionService.endSession(BigInt(req.user!.sessionId));
  sendSuccess(res, {}, "Logout successful");
}

/** Returns the current user and session (already loaded by `authenticate`). */
export function me(req: Request, res: Response): void {
  sendSuccess(res, { ...req.user! }, "Success");
}
