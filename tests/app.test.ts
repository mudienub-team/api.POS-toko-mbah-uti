import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/config/database.js", () => ({
  isDatabaseHealthy: vi.fn(),
}));

import app from "@/app.js";
import { isDatabaseHealthy } from "@/config/database.js";

describe("GET /api/health", () => {
  beforeEach(() => {
    vi.mocked(isDatabaseHealthy).mockReset();
  });

  it("200 when database is connected", async () => {
    vi.mocked(isDatabaseHealthy).mockResolvedValue(true);

    const res = await request(app).get("/api/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      message: "Backend is running",
      data: { database: "up" },
    });
  });

  it("503 when database is unreachable", async () => {
    vi.mocked(isDatabaseHealthy).mockResolvedValue(false);

    const res = await request(app).get("/api/health");

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      message: "Database is unreachable",
      data: { database: "down" },
    });
  });

  it("404 with base response shape for unknown routes", async () => {
    const res = await request(app).get("/api/nope");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: "Route not found", data: null });
  });
});
