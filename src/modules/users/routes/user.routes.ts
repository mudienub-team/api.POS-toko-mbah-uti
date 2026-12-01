import { Router } from "express";
import { authenticate } from "@/modules/auth/index.js";
import { authorize } from "@/shared/middlewares/authorize.js";
import { validateBody, validateQuery } from "@/shared/middlewares/validate.js";
import * as userController from "../controllers/user.controller.js";
import { createUserSchema, listUsersQuerySchema } from "../schemas/user.schema.js";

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

export default router;
