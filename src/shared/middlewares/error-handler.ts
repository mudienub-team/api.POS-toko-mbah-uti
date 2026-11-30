import type { NextFunction, Request, Response } from "express";
import { config } from "@/config/index.js";
import { AppError } from "@/shared/utils/app-error.js";
import { sendError } from "@/shared/utils/response.js";

export function notFoundHandler(_req: Request, res: Response): void {
  sendError(res, 404, "Route not found");
}

export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (error instanceof AppError) {
    sendError(res, error.status, error.message, error.data);
    return;
  }

  if (
    typeof error === "object" &&
    error !== null &&
    "type" in error &&
    (error as { type: unknown }).type === "entity.parse.failed"
  ) {
    sendError(res, 400, "Invalid JSON body");
    return;
  }

  if (!config.isTest) {
    console.error("Unhandled error:", error);
  }
  sendError(res, 500, "Internal server error");
}
