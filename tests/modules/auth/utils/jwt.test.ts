import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import { signAccessToken, verifyAccessToken } from "@/modules/auth/utils/jwt.js";

const sign = (payload: Record<string, unknown>) =>
  jwt.sign(payload, process.env.JWT_SECRET!, { algorithm: "HS256" });

describe("jwt utils", () => {
  it("round-trips a payload", () => {
    const token = signAccessToken({ sub: "1", sid: "42" });
    expect(verifyAccessToken(token)).toEqual({ sub: "1", sid: "42" });
  });

  it("rejects a token without sub or sid", () => {
    expect(() => verifyAccessToken(sign({ sub: "1" }))).toThrow();
    expect(() => verifyAccessToken(sign({ sid: "1" }))).toThrow();
  });

  it("rejects non-numeric ids (they are converted to BigInt later)", () => {
    expect(() => verifyAccessToken(sign({ sub: "1", sid: "abc" }))).toThrow();
    expect(() => verifyAccessToken(sign({ sub: "1.5", sid: "1" }))).toThrow();
  });
});
