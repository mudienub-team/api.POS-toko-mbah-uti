import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/config/database.js", () => ({
  prisma: { auditLog: { create: vi.fn() } },
}));

import { prisma } from "@/config/database.js";
import {
  AuditAction,
  AUDIT_REASON_MAX_LENGTH,
  auditReasonSchema,
  recordAudit,
  type AuditDb,
} from "@/modules/audit/index.js";

const create = vi.mocked(prisma.auditLog.create);

const lastData = () => create.mock.calls[0]![0].data;

beforeEach(() => {
  create.mockReset();
  create.mockImplementation((async ({ data }: { data: object }) => ({
    auditId: 1n,
    ...data,
  })) as never);
});

describe("recordAudit", () => {
  it("writes actor, action, before/after and reason", async () => {
    const entry = await recordAudit({
      actorUserId: 7n,
      action: AuditAction.PRICE_CHANGE,
      before: { sellingPrice: "10000.00" },
      after: { sellingPrice: "12000.00" },
      reason: "Supplier raised the price",
    });

    expect(create).toHaveBeenCalledTimes(1);
    expect(lastData()).toMatchObject({
      actorUserId: 7n,
      actionType: "price.change",
      beforeValue: '{"sellingPrice":"10000.00"}',
      afterValue: '{"sellingPrice":"12000.00"}',
      reason: "Supplier raised the price",
    });
    expect(entry.auditId).toBe(1n);
  });

  it("sets event time from the application", async () => {
    const before = Date.now();
    await recordAudit({ actorUserId: 1n, action: AuditAction.AUTH_LOGIN });

    const eventTime = lastData().eventTime as Date;
    expect(eventTime).toBeInstanceOf(Date);
    expect(eventTime.getTime()).toBeGreaterThanOrEqual(before);
    expect(eventTime.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("accepts the actor id as string (req.user.userId) or number", async () => {
    await recordAudit({ actorUserId: "42", action: AuditAction.AUTH_LOGOUT });
    await recordAudit({ actorUserId: 43, action: AuditAction.AUTH_LOGOUT });

    expect(create.mock.calls[0]![0].data.actorUserId).toBe(42n);
    expect(create.mock.calls[1]![0].data.actorUserId).toBe(43n);
  });

  it("stores null for omitted before/after and blank reason", async () => {
    await recordAudit({
      actorUserId: 1n,
      action: AuditAction.AUTH_LOGIN,
      reason: "   ",
    });

    expect(lastData()).toMatchObject({
      beforeValue: null,
      afterValue: null,
      reason: null,
    });
  });

  it("trims the reason", async () => {
    await recordAudit({
      actorUserId: 1n,
      action: AuditAction.STOCK_ADJUSTMENT,
      reason: "  stock opname  ",
    });

    expect(lastData().reason).toBe("stock opname");
  });

  it("never stores credentials from snapshots", async () => {
    await recordAudit({
      actorUserId: 1n,
      action: AuditAction.USER_ROLE_CHANGE,
      before: { role: "kasir", passwordHash: "$2b$10$abc" },
      after: { role: "admin", passwordHash: "$2b$10$abc" },
    });

    const { beforeValue, afterValue } = lastData();
    expect(beforeValue).not.toContain("$2b$10$abc");
    expect(afterValue).not.toContain("$2b$10$abc");
  });

  it("uses the given transaction client instead of the global one", async () => {
    const txCreate = vi.fn().mockResolvedValue({ auditId: 9n });
    const tx = { auditLog: { create: txCreate } } as unknown as AuditDb;

    await recordAudit(
      { actorUserId: 1n, action: AuditAction.AUTH_LOGIN },
      tx,
    );

    expect(txCreate).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects an unknown action and writes nothing", async () => {
    await expect(
      recordAudit({
        actorUserId: 1n,
        action: "made.up" as AuditAction,
      }),
    ).rejects.toThrow("Unknown audit action");
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects a reason that is too long and writes nothing", async () => {
    await expect(
      recordAudit({
        actorUserId: 1n,
        action: AuditAction.AUTH_LOGIN,
        reason: "x".repeat(AUDIT_REASON_MAX_LENGTH + 1),
      }),
    ).rejects.toThrow("at most");
    expect(create).not.toHaveBeenCalled();
  });

  it("propagates database errors (a failed audit must fail the operation)", async () => {
    create.mockRejectedValueOnce(new Error("db down") as never);

    await expect(
      recordAudit({ actorUserId: 1n, action: AuditAction.AUTH_LOGIN }),
    ).rejects.toThrow("db down");
  });
});

describe("auditReasonSchema", () => {
  it("trims and accepts a normal reason", () => {
    expect(auditReasonSchema.parse("  typo fix ")).toBe("typo fix");
  });

  it("rejects empty and too long reasons", () => {
    expect(auditReasonSchema.safeParse("   ").success).toBe(false);
    expect(
      auditReasonSchema.safeParse("x".repeat(AUDIT_REASON_MAX_LENGTH + 1))
        .success,
    ).toBe(false);
  });
});
