import { Router } from "express";
import * as authController from "@/controllers/auth.controller.js";
import { authenticate } from "@/middlewares/authenticate.js";
import { validateBody } from "@/middlewares/validate.js";
import { loginSchema } from "@/schemas/auth.schema.js";

const router = Router();

router.post("/login", validateBody(loginSchema), authController.login);
router.post("/logout", authenticate, authController.logout);
router.get("/me", authenticate, authController.me);

export default router;
