import { describe, expect, it } from "vitest";
import { comparePassword, hashPassword } from "@/shared/utils/password.js";

describe("password utils", () => {
  it("hashes (never stores plain text) and verifies", async () => {
    const hash = await hashPassword("Rahasia123");

    expect(hash).not.toContain("Rahasia123");
    expect(hash).toMatch(/^\$2[aby]\$/);
    expect(await comparePassword("Rahasia123", hash)).toBe(true);
    expect(await comparePassword("salah", hash)).toBe(false);
  });

  it("produces a different hash each time (salted)", async () => {
    expect(await hashPassword("same")).not.toBe(await hashPassword("same"));
  });
});
