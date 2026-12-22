import { Router } from "express";
import { authenticate } from "@/modules/auth/index.js";
import { authorize } from "@/shared/middlewares/authorize.js";
import { validateBody, validateParams } from "@/shared/middlewares/validate.js";
import * as controller from "../controllers/barcode.controller.js";
import * as schema from "../schemas/product.schema.js";

const router = Router();
const variantParams = validateParams(schema.variantParamSchema);
const barcodeParams = validateParams(schema.barcodeParamSchema);
const valueParams = validateParams(schema.barcodeValueParamSchema);
const read = [authenticate, authorize("barcodes:read")];
const create = [authenticate, authorize("barcodes:create")];
const update = [authenticate, authorize("barcodes:update")];

const lookup = "/barcode/:barcodeValue";
const collection = "/:productId/variants/:variantId/barcodes";
const item = `${collection}/:barcodeId`;

router.get(lookup, ...read, valueParams, controller.lookup);
router.get(collection, ...read, variantParams, controller.list);
router.post(collection, ...create, variantParams, validateBody(schema.createBarcodeSchema), controller.create);
router.post(`${collection}/generate`, ...create, variantParams, validateBody(schema.generateBarcodeSchema), controller.generate);
router.post("/barcode-labels", authenticate, authorize("barcodes:print"), validateBody(schema.printLabelsSchema), controller.printLabels);
// PUT replaces every editable attribute, so an omitted source is cleared.
router.put(item, ...update, barcodeParams, validateBody(schema.replaceBarcodeSchema), controller.update);
router.patch(item, ...update, barcodeParams, validateBody(schema.updateBarcodeSchema), controller.update);
// Always 403: there is no permanent delete.
router.delete([lookup, collection, item], authenticate, authorize("barcodes:delete"));

export default router;
