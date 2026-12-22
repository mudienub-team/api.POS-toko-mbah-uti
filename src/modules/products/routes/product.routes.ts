import { Router } from "express";
import { authenticate } from "@/modules/auth/index.js";
import { authorize } from "@/shared/middlewares/authorize.js";
import { validateBody, validateParams, validateQuery } from "@/shared/middlewares/validate.js";
import * as controller from "../controllers/product.controller.js";
import * as schema from "../schemas/product.schema.js";
import barcodeRoutes from "./barcode.routes.js";
import batchRoutes from "./batch.routes.js";

const router = Router();
const productParams = validateParams(schema.productParamSchema);
const variantParams = validateParams(schema.variantParamSchema);
const read = [authenticate, authorize("products:read")];
const create = [authenticate, authorize("products:create")];
const update = [authenticate, authorize("products:update")];
const status = [authenticate, authorize("products:update-status")];

router.get("/", ...read, validateQuery(schema.listProductsQuerySchema), controller.list);
router.get("/:productId", ...read, productParams, controller.get);
router.post("/", ...create, validateBody(schema.createProductSchema), controller.create);
router.put("/:productId", ...update, productParams, validateBody(schema.replaceProductSchema), controller.update);
router.patch("/:productId", ...update, productParams, validateBody(schema.updateProductSchema), controller.update);
router.patch("/:productId/status", ...status, productParams, validateBody(schema.updateStatusSchema), controller.setStatus);
router.post("/:productId/variants", ...create, productParams, validateBody(schema.createVariantSchema), controller.addVariant);
router.patch("/:productId/variants/:variantId", ...update, variantParams, validateBody(schema.updateVariantSchema), controller.updateVariant);
router.patch("/:productId/variants/:variantId/status", ...status, variantParams, validateBody(schema.updateStatusSchema), controller.setVariantStatus);
// Always 403: there is no permanent delete.
router.delete(["/:productId", "/:productId/variants/:variantId"], authenticate, authorize("products:delete"));

router.use(barcodeRoutes);
router.use(batchRoutes);

export default router;
