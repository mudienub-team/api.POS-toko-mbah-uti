import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/config/database.js", () => ({
  prisma: { userAccount: { upsert: vi.fn() } },
}));

import { prisma } from "@/config/database.js";
import { UserRole } from "@/shared/constants/roles.js";
import { DEV_USERS, seedUsers } from "@/modules/auth/seeds/users.seed.js";
import { comparePassword } from "@/shared/utils/password.js";

const upsert = vi.mocked(prisma.userAccount.upsert);

beforeEach(() => upsert.mockReset());

describe("seedUsers", () => {
  it("defines exactly one user per role", () => {
    expect(DEV_USERS.map((u) => u.role).sort()).toEqual(
      Object.values(UserRole).sort(),
    );
  });

  it("upserts each user with a hashed password and active status", async () => {
    await seedUsers("secret123");

    expect(upsert).toHaveBeenCalledTimes(DEV_USERS.length);

    for (const [i, user] of DEV_USERS.entries()) {
      const arg = upsert.mock.calls[i]![0];
      expect(arg.where).toEqual({ username: user.username });
      expect(arg.create).toMatchObject({
        username: user.username,
        role: user.role,
        accountStatus: "active",
      });
      expect(arg.create.passwordHash).not.toContain("secret123");
      expect(await comparePassword("secret123", arg.create.passwordHash)).toBe(true);
    }
  });
});
