import { Router } from "express";
import { authenticate } from "@/modules/auth/index.js";
import { authorize } from "@/shared/middlewares/authorize.js";
import { validateBody, validateParams, validateQuery } from "@/shared/middlewares/validate.js";
import * as controller from "../controllers/batch.controller.js";
import * as schema from "../schemas/product.schema.js";

const router = Router();
const productParams = validateParams(schema.productParamSchema);
const variantParams = validateParams(schema.variantParamSchema);
const batchParams = validateParams(schema.batchParamSchema);
const read = [authenticate, authorize("batches:read")];
const create = [authenticate, authorize("batches:create")];
const update = [authenticate, authorize("batches:update")];

const collection = "/:productId/variants/:variantId/batches";
const item = `${collection}/:batchId`;

router.patch("/:productId/batch-tracking", authenticate, authorize("products:update"), productParams, validateBody(schema.updateBatchTrackingSchema), controller.setTracking);
router.get(collection, ...read, variantParams, validateQuery(schema.listBatchesQuerySchema), controller.list);
router.get(item, ...read, batchParams, controller.get);
router.post(collection, ...create, variantParams, validateBody(schema.createBatchSchema), controller.create);
// PUT replaces every editable attribute, so it takes the same body as create.
router.put(item, ...update, batchParams, validateBody(schema.createBatchSchema), controller.update);
router.patch(item, ...update, batchParams, validateBody(schema.updateBatchSchema), controller.update);
// Always 403: there is no permanent delete.
router.delete([collection, item], authenticate, authorize("batches:delete"));

export default router;
