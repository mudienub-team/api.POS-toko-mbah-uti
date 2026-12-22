import type { Request, Response } from "express";
import { sendSuccess } from "@/shared/utils/response.js";
import * as priceRequestService from "../services/price-request.service.js";

const requestId = (res: Response) => BigInt((res.locals.params as { requestId: string }).requestId);

export async function list(_req: Request, res: Response): Promise<void> {
  sendSuccess(res, await priceRequestService.listPriceRequests(res.locals.query));
}

export async function create(req: Request, res: Response): Promise<void> {
  const data = await priceRequestService.createPriceRequest(req.body, req.user!);
  sendSuccess(res, data, "Price change submitted for approval", 202);
}

export async function approve(req: Request, res: Response): Promise<void> {
  const data = await priceRequestService.approvePriceRequest(requestId(res), req.user!);
  sendSuccess(res, data, "Price change approved");
}

export async function reject(req: Request, res: Response): Promise<void> {
  const data = await priceRequestService.rejectPriceRequest(
    requestId(res),
    req.body.rejectionReason,
    req.user!,
  );
  sendSuccess(res, data, "Price change rejected");
}
