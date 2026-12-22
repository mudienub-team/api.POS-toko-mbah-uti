import { Router } from "express";
import { authenticate } from "@/modules/auth/index.js";
import { authorize } from "@/shared/middlewares/authorize.js";
import { validateBody, validateParams, validateQuery } from "@/shared/middlewares/validate.js";
import * as controller from "../controllers/supplier.controller.js";
import * as schema from "../schemas/supplier.schema.js";

const router = Router();
const params = validateParams(schema.supplierParamSchema);
const read = [authenticate, authorize("suppliers:read")];
const create = [authenticate, authorize("suppliers:create")];
const update = [authenticate, authorize("suppliers:update")];
const status = [authenticate, authorize("suppliers:update-status")];

router.get("/", ...read, validateQuery(schema.listSuppliersQuerySchema), controller.list);
router.get("/:supplierId", ...read, params, controller.get);
router.post("/", ...create, validateBody(schema.createSupplierSchema), controller.create);
router.put("/:supplierId", ...update, params, validateBody(schema.replaceSupplierSchema), controller.update);
router.patch("/:supplierId", ...update, params, validateBody(schema.updateSupplierSchema), controller.update);
router.patch(
  "/:supplierId/status",
  ...status,
  params,
  validateBody(schema.updateSupplierStatusSchema),
  controller.setStatus,
);
// Always 403: there is no permanent delete.
router.delete("/:supplierId", authenticate, authorize("suppliers:delete"));

export default router;
