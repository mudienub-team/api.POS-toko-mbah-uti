import { describe, expect, it } from "vitest";
import {
  REDACTED_VALUE,
  serializeAuditValue,
} from "@/modules/audit/utils/serialize.js";

describe("serializeAuditValue", () => {
  it("returns null for undefined and null", () => {
    expect(serializeAuditValue(undefined)).toBeNull();
    expect(serializeAuditValue(null)).toBeNull();
  });

  it("serializes plain objects as JSON text", () => {
    expect(serializeAuditValue({ name: "Sugar", qty: 3 })).toBe(
      '{"name":"Sugar","qty":3}',
    );
  });

  it("converts BigInt (also nested) to string", () => {
    expect(serializeAuditValue({ id: 10n, nested: { ref: 2n } })).toBe(
      '{"id":"10","nested":{"ref":"2"}}',
    );
  });

  it("converts Date to an ISO string", () => {
    const date = new Date("2026-11-30T03:10:00.000Z");
    expect(serializeAuditValue({ at: date })).toBe(
      '{"at":"2026-11-30T03:10:00.000Z"}',
    );
  });

  it("uses toJSON of value objects such as Prisma Decimal", () => {
    const decimalLike = { toJSON: () => "12500.50" };
    expect(serializeAuditValue({ price: decimalLike })).toBe(
      '{"price":"12500.50"}',
    );
  });

  it("redacts credential-like keys at any depth", () => {
    const result = JSON.parse(
      serializeAuditValue({
        username: "admin",
        passwordHash: "$2b$10$abc",
        newPassword: "secret123",
        user: { accessToken: "jwt" },
        clientSecret: "x",
      })!,
    );

    expect(result).toEqual({
      username: "admin",
      passwordHash: REDACTED_VALUE,
      newPassword: REDACTED_VALUE,
      user: { accessToken: REDACTED_VALUE },
      clientSecret: REDACTED_VALUE,
    });
  });

  it("serializes primitives as JSON", () => {
    expect(serializeAuditValue("active")).toBe('"active"');
    expect(serializeAuditValue(5)).toBe("5");
  });
});
