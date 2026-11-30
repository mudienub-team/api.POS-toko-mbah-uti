import type { NextFunction, Request, Response } from "express";
import type { ZodType } from "zod";
import { AppError } from "@/shared/utils/app-error.js";

/** Validates req.body and replaces it with the parsed (trimmed/typed) value. */
export function validateBody(schema: ZodType) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body ?? {});

    if (!result.success) {
      const errors = result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      }));
      throw new AppError(400, "Validation failed", { errors });
    }

    req.body = result.data;
    next();
  };
}
