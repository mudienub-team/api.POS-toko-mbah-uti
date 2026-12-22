import type { Request, Response } from "express";
import { sendSuccess } from "@/shared/utils/response.js";
import * as barcodeService from "../services/barcode.service.js";

const ids = (res: Response) => {
  const { productId, variantId, barcodeId } = res.locals.params as {
    productId: string;
    variantId: string;
    barcodeId?: string;
  };
  return {
    productId: BigInt(productId),
    variantId: BigInt(variantId),
    barcodeId: BigInt(barcodeId ?? 0),
  };
};

export async function lookup(req: Request, res: Response): Promise<void> {
  const { barcodeValue } = res.locals.params as { barcodeValue: string };
  sendSuccess(res, await barcodeService.findByBarcode(barcodeValue, req.user!));
}

export async function list(req: Request, res: Response): Promise<void> {
  sendSuccess(res, await barcodeService.listBarcodes(ids(res), req.user!));
}

export async function create(req: Request, res: Response): Promise<void> {
  const data = await barcodeService.createBarcode(ids(res), req.body, req.user!);
  sendSuccess(res, data, "Barcode created", 201);
}

export async function update(req: Request, res: Response): Promise<void> {
  const data = await barcodeService.updateBarcode(ids(res), req.body, req.user!);
  sendSuccess(res, data, data.changed ? "Barcode updated" : "No changes");
}
