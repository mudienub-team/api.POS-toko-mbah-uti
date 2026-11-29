import type { Response } from "express";

/** Base response shape for every endpoint. */
export interface ApiResponse<T extends object | null = object | null> {
  message: string;
  data: T;
}

export function sendSuccess<T extends object>(
  res: Response,
  data: T,
  message = "Success",
  status = 200,
): Response<ApiResponse<T>> {
  return res.status(status).json({ message, data });
}

export function sendError(
  res: Response,
  status: number,
  message: string,
  data: object | null = null,
): Response<ApiResponse<object | null>> {
  return res.status(status).json({ message, data });
}
