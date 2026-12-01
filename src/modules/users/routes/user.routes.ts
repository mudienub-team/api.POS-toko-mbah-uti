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

export default router;
