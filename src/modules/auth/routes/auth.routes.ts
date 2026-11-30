import { Router } from "express";
import * as authController from "../controllers/auth.controller.js";
import { authenticate } from "../middlewares/authenticate.js";
import { authorize } from "@/shared/middlewares/authorize.js";
import { validateBody } from "@/shared/middlewares/validate.js";
import { loginSchema } from "../schemas/auth.schema.js";

const router = Router();

router.post("/login", validateBody(loginSchema), authController.login);
router.post(
  "/logout",
  authenticate,
  authorize("auth:logout"),
  authController.logout,
);
router.get("/me", authenticate, authorize("auth:me"), authController.me);

export default router;
