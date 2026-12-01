import type { NextFunction, Request, Response } from "express";
import type { ZodError, ZodType } from "zod";
import { AppError } from "@/shared/utils/app-error.js";

function validationError(error: ZodError): AppError {
  const errors = error.issues.map((issue) => ({
    field: issue.path.join("."),
    message: issue.message,
  }));
  return new AppError(400, "Validation failed", { errors });
}

/** Validates req.body and replaces it with the parsed (trimmed/typed) value. */
export function validateBody(schema: ZodType) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body ?? {});

    if (!result.success) {
      throw validationError(result.error);
    }

    req.body = result.data;
    next();
  };
}

/**
 * Validates req.query and exposes the parsed value as `res.locals.query`.
 * (In Express 5 `req.query` is read-only, so it cannot be replaced.)
 */
export function validateQuery(schema: ZodType) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.query);

    if (!result.success) {
      throw validationError(result.error);
    }

    res.locals.query = result.data;
    next();
  };
}

/**
 * Validates req.params and exposes the parsed value as `res.locals.params`
 * (same approach as `validateQuery`: the original object is left untouched).
 */
export function validateParams(schema: ZodType) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.params);

    if (!result.success) {
      throw validationError(result.error);
    }

    res.locals.params = result.data;
    next();
  };
}
