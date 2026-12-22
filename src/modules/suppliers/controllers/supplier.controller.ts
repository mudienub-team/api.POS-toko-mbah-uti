import type { Request, Response } from "express";
import { sendSuccess } from "@/shared/utils/response.js";
import * as supplierService from "../services/supplier.service.js";

const supplierIdOf = (res: Response) =>
  BigInt((res.locals.params as { supplierId: string }).supplierId);

export async function list(_req: Request, res: Response): Promise<void> {
  sendSuccess(res, await supplierService.listSuppliers(res.locals.query));
}

export async function get(_req: Request, res: Response): Promise<void> {
  sendSuccess(res, await supplierService.getSupplier(supplierIdOf(res)));
}

export async function create(req: Request, res: Response): Promise<void> {
  const data = await supplierService.createSupplier(req.body, req.user!);
  sendSuccess(res, data, "Supplier created", 201);
}

export async function update(req: Request, res: Response): Promise<void> {
  const data = await supplierService.updateSupplier(supplierIdOf(res), req.body, req.user!);
  sendSuccess(res, data, data.changed ? "Supplier updated" : "No changes");
}
