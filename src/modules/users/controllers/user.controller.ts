import type { Request, Response } from "express";
import { sendSuccess } from "@/shared/utils/response.js";
import { AccountStatus } from "../constants/user-status.js";
import * as userService from "../services/user.service.js";

export async function list(_req: Request, res: Response): Promise<void> {
  const data = await userService.listUsers(res.locals.query);
  sendSuccess(res, data, "Success");
}

export async function create(req: Request, res: Response): Promise<void> {
  const data = await userService.createUser(req.body, req.user!.userId);
  sendSuccess(res, data, "User created", 201);
}

export async function update(req: Request, res: Response): Promise<void> {
  const { userId } = res.locals.params as { userId: string };
  const data = await userService.updateUser(BigInt(userId), req.body, req.user!);
  sendSuccess(
    res,
    data,
    data.changedFields.length > 0 ? "User updated" : "No changes",
  );
}

export async function setStatus(req: Request, res: Response): Promise<void> {
  const { userId } = res.locals.params as { userId: string };
  const data = await userService.setUserStatus(BigInt(userId), req.body, req.user!);
  const message = !data.changed
    ? "No changes"
    : data.user.accountStatus === AccountStatus.ACTIVE
      ? "User activated"
      : "User deactivated";
  sendSuccess(res, data, message);
}
