import { Router } from "express";
import { authenticate } from "@/modules/auth/index.js";
import { authorize } from "@/shared/middlewares/authorize.js";
import { validateBody, validateParams, validateQuery } from "@/shared/middlewares/validate.js";
import * as controller from "../controllers/price-request.controller.js";
import * as schema from "../schemas/product.schema.js";

const router = Router();
const params = validateParams(schema.requestParamSchema);
const review = [authenticate, authorize("price-requests:review")];

router.get("/", authenticate, authorize("price-requests:list"), validateQuery(schema.listPriceRequestsQuerySchema), controller.list);
router.post("/", authenticate, authorize("price-requests:create"), validateBody(schema.createPriceRequestSchema), controller.create);
router.patch("/:requestId/approve", ...review, params, validateBody(schema.approvePriceRequestSchema), controller.approve);
router.patch("/:requestId/reject", ...review, params, validateBody(schema.rejectPriceRequestSchema), controller.reject);

export default router;
