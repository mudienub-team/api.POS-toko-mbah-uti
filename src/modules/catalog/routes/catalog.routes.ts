import { Router, type Request, type Response } from "express";
import type { ZodType } from "zod";
import { authenticate } from "@/modules/auth/index.js";
import { authorize } from "@/shared/middlewares/authorize.js";
import { validateBody, validateParams, validateQuery } from "@/shared/middlewares/validate.js";
import { sendSuccess } from "@/shared/utils/response.js";
import * as schema from "../schemas/catalog.schema.js";
import * as service from "../services/catalog.service.js";

/** Builds the identical endpoints of one master data type. */
function buildRouter(resource: service.CatalogResource, createBody: ZodType, updateBody: ZodType) {
  const router = Router();
  const params = validateParams(schema.catalogParamSchema);
  const read = [authenticate, authorize("catalog:read")];
  const write = [authenticate, authorize("catalog:update")];
  const idOf = (res: Response) => BigInt((res.locals.params as { id: string }).id);

  async function rename(req: Request, res: Response): Promise<void> {
    const input = { id: idOf(res), name: req.body[resource.nameKey], reason: req.body.reason };
    const data = await service.rename(resource, input, req.user!);
    sendSuccess(res, data, data.changed ? `${resource.label} updated` : "No changes");
  }

  router.get("/", ...read, validateQuery(schema.listCatalogQuerySchema), async (_req, res) => {
    sendSuccess(res, await service.list(resource, res.locals.query));
  });
  router.get("/:id", ...read, params, async (_req, res) => {
    sendSuccess(res, await service.get(resource, idOf(res)));
  });
  router.post(
    "/",
    authenticate,
    authorize("catalog:create"),
    validateBody(createBody),
    async (req, res) => {
      const data = await service.create(resource, req.body[resource.nameKey], req.user!);
      sendSuccess(res, data, `${resource.label} created`, 201);
    },
  );
  router.put("/:id", ...write, params, validateBody(updateBody), rename);
  router.patch("/:id", ...write, params, validateBody(updateBody), rename);
  // Always 403: there is no permanent delete.
  router.delete(["/", "/:id"], authenticate, authorize("catalog:delete"));

  return router;
}

export const categoryRoutes = buildRouter(
  service.categoryResource,
  schema.createCategorySchema,
  schema.updateCategorySchema,
);
export const brandRoutes = buildRouter(
  service.brandResource,
  schema.createBrandSchema,
  schema.updateBrandSchema,
);
