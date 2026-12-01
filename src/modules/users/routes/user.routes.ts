import { Router } from "express";
import { authenticate } from "@/modules/auth/index.js";
import { authorize } from "@/shared/middlewares/authorize.js";
import {
  validateBody,
  validateParams,
  validateQuery,
} from "@/shared/middlewares/validate.js";
import * as userController from "../controllers/user.controller.js";
import {
  createUserSchema,
  listUsersQuerySchema,
  updateUserSchema,
  updateUserStatusSchema,
  userIdParamSchema,
} from "../schemas/user.schema.js";

const router = Router();

router.get(
  "/",
  authenticate,
  authorize("users:list"),
  validateQuery(listUsersQuerySchema),
  userController.list,
);
router.post(
  "/",
  authenticate,
  authorize("users:create"),
  validateBody(createUserSchema),
  userController.create,
);
router.patch(
  "/:userId",
  authenticate,
  authorize("users:update"),
  validateParams(userIdParamSchema),
  validateBody(updateUserSchema),
  userController.update,
);
router.patch(
  "/:userId/status",
  authenticate,
  authorize("users:update-status"),
  validateParams(userIdParamSchema),
  validateBody(updateUserStatusSchema),
  userController.setStatus,
);

export default router;
