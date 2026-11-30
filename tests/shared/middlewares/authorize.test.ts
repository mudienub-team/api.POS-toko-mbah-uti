import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { ACCESS_MATRIX } from "@/shared/constants/permissions.js";
import { UserRole } from "@/shared/constants/roles.js";
import { authorize, authorizeRoles } from "@/shared/middlewares/authorize.js";
import { errorHandler } from "@/shared/middlewares/error-handler.js";

/** Membangun app mini; `role` mensimulasikan hasil `authenticate`. */
function buildApp(
  role: UserRole | undefined,
  guard: ReturnType<typeof authorizeRoles>,
) {
  const app = express();
  app.use((req, _res, next) => {
    if (role) {
      req.user = { userId: "1", username: "u", role, sessionId: "1" };
    }
    next();
  });
  app.get("/protected", guard, (_req, res) => {
    res.json({ message: "ok", data: {} });
  });
  app.use(errorHandler);
  return app;
}

const ROLES = [UserRole.OWNER, UserRole.ADMIN, UserRole.KASIR];

describe("authorizeRoles", () => {
  it.each([
    [UserRole.OWNER, 200],
    [UserRole.ADMIN, 200],
    [UserRole.KASIR, 403],
  ])("role %s -> %i pada endpoint Owner+Admin", async (role, status) => {
    const res = await request(
      buildApp(role, authorizeRoles(UserRole.OWNER, UserRole.ADMIN)),
    ).get("/protected");

    expect(res.status).toBe(status);
  });

  it("403 memakai format error standar { message, data: null }", async () => {
    const res = await request(
      buildApp(UserRole.KASIR, authorizeRoles(UserRole.OWNER)),
    ).get("/protected");

    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      message: "You do not have permission to access this resource",
      data: null,
    });
  });

  it("hanya Owner: Admin dan Kasir ditolak 403", async () => {
    for (const role of [UserRole.ADMIN, UserRole.KASIR]) {
      const res = await request(
        buildApp(role, authorizeRoles(UserRole.OWNER)),
      ).get("/protected");
      expect(res.status).toBe(403);
    }
  });

  it("401 (bukan 403) jika req.user belum diisi oleh authenticate", async () => {
    const res = await request(
      buildApp(undefined, authorizeRoles(UserRole.OWNER)),
    ).get("/protected");

    expect(res.status).toBe(401);
  });

  it("menolak role yang tidak dikenal (default deny)", async () => {
    const res = await request(
      buildApp("hacker" as UserRole, authorizeRoles(...ROLES)),
    ).get("/protected");

    expect(res.status).toBe(403);
  });

  it("tanpa daftar role, semua role ditolak", async () => {
    const res = await request(
      buildApp(UserRole.OWNER, authorizeRoles()),
    ).get("/protected");

    expect(res.status).toBe(403);
  });
});

describe("authorize (ACCESS_MATRIX)", () => {
  const permissions = Object.keys(ACCESS_MATRIX) as (keyof typeof ACCESS_MATRIX)[];

  for (const permission of permissions) {
    for (const role of ROLES) {
      const allowed = (ACCESS_MATRIX[permission] as readonly UserRole[]).includes(role);

      it(`${permission}: ${role} -> ${allowed ? 200 : 403}`, async () => {
        const res = await request(buildApp(role, authorize(permission))).get(
          "/protected",
        );

        expect(res.status).toBe(allowed ? 200 : 403);
      });
    }
  }
});
