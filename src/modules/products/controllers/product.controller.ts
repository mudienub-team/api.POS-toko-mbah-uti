import type { Request, Response } from "express";
import { sendSuccess } from "@/shared/utils/response.js";
import * as productService from "../services/product.service.js";

const ids = (res: Response) => {
  const { productId, variantId } = res.locals.params as { productId: string; variantId?: string };
  return { productId: BigInt(productId), variantId: BigInt(variantId ?? 0) };
};

export async function list(req: Request, res: Response): Promise<void> {
  sendSuccess(res, await productService.listProducts(res.locals.query, req.user!));
}

export async function get(req: Request, res: Response): Promise<void> {
  sendSuccess(res, await productService.getProduct(ids(res).productId, req.user!));
}

export async function create(req: Request, res: Response): Promise<void> {
  const data = await productService.createProduct(req.body, req.user!);
  sendSuccess(res, data, "Product created", 201);
}

export async function update(req: Request, res: Response): Promise<void> {
  const data = await productService.updateProduct(ids(res).productId, req.body, req.user!);
  sendSuccess(res, data, data.changed ? "Product updated" : "No changes");
}

export async function setStatus(req: Request, res: Response): Promise<void> {
  const data = await productService.setProductStatus(ids(res).productId, req.body, req.user!);
  sendSuccess(res, data, data.changed ? "Product status updated" : "No changes");
}

export async function addVariant(req: Request, res: Response): Promise<void> {
  const data = await productService.addVariant(ids(res).productId, req.body, req.user!);
  sendSuccess(res, data, "Variant created", 201);
}

export async function updateVariant(req: Request, res: Response): Promise<void> {
  const { productId, variantId } = ids(res);
  const data = await productService.updateVariant(productId, variantId, req.body, req.user!);
  sendSuccess(res, data, data.changed ? "Variant updated" : "No changes");
}

export async function setVariantStatus(req: Request, res: Response): Promise<void> {
  const { productId, variantId } = ids(res);
  const data = await productService.setVariantStatus(productId, variantId, req.body, req.user!);
  sendSuccess(res, data, data.changed ? "Variant status updated" : "No changes");
}
