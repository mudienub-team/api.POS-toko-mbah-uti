import type { Request, Response } from "express";
import * as authService from "@/services/auth.service.js";
import * as sessionService from "@/services/session.service.js";
import { sendSuccess } from "@/utils/response.js";

export async function login(req: Request, res: Response): Promise<void> {
  const data = await authService.login(req.body, { ip: req.ip });
  sendSuccess(res, data, "Login successful");
}


/** Returns the current user and session (already loaded by `authenticate`). */
export function me(req: Request, res: Response): void {
  sendSuccess(res, { ...req.user! }, "Success");
}
