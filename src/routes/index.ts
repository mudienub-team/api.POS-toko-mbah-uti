import { Router } from "express";
import { authRoutes } from "@/modules/auth/index.js";
import { userRoutes } from "@/modules/users/index.js";

const router = Router();

router.use("/auth", authRoutes);
router.use("/users", userRoutes);

export default router;
