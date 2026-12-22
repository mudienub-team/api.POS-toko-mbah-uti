import type { Request, Response } from "express";
import { sendSuccess } from "@/shared/utils/response.js";
import * as batchService from "../services/batch.service.js";

const ids = (res: Response) => {
  const { productId, variantId, batchId } = res.locals.params as Record<string, string | undefined>;
  return {
    ref: { productId: BigInt(productId ?? 0), variantId: BigInt(variantId ?? 0) },
    batchId: BigInt(batchId ?? 0),
  };
};

export async function setTracking(req: Request, res: Response): Promise<void> {
  const { productId } = ids(res).ref;
  const data = await batchService.setBatchTracking(productId, req.body, req.user!);
  sendSuccess(res, data, data.changed ? "Batch tracking updated" : "No changes");
}

export async function list(req: Request, res: Response): Promise<void> {
  sendSuccess(res, await batchService.listBatches(ids(res).ref, res.locals.query, req.user!));
}

export async function get(req: Request, res: Response): Promise<void> {
  const { ref, batchId } = ids(res);
  sendSuccess(res, await batchService.getBatch(ref, batchId, req.user!));
}

export async function create(req: Request, res: Response): Promise<void> {
  const data = await batchService.createBatch(ids(res).ref, req.body, req.user!);
  sendSuccess(res, data, "Batch created", 201);
}

export async function update(req: Request, res: Response): Promise<void> {
  const { ref, batchId } = ids(res);
  const data = await batchService.updateBatch(ref, batchId, req.body, req.user!);
  sendSuccess(res, data, data.changed ? "Batch updated" : "No changes");
}
