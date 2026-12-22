import { Router } from "express";
import { authRoutes } from "@/modules/auth/index.js";
import { brandRoutes, categoryRoutes } from "@/modules/catalog/index.js";
import { priceRequestRoutes, productRoutes } from "@/modules/products/index.js";
import { supplierRoutes } from "@/modules/suppliers/index.js";
import { userRoutes } from "@/modules/users/index.js";

const router = Router();

router.use("/auth", authRoutes);
router.use("/users", userRoutes);
router.use("/categories", categoryRoutes);
router.use("/brands", brandRoutes);
router.use("/products", productRoutes);
router.use("/suppliers", supplierRoutes);
router.use("/price-change-requests", priceRequestRoutes);

export default router;
