import cors from "cors";
import express from "express";
import { isDatabaseHealthy } from "@/config/database.js";
import { config } from "@/config/index.js";
import { createDocsRouter } from "@/docs/index.js";
import { errorHandler, notFoundHandler } from "@/shared/middlewares/error-handler.js";
import routes from "@/routes/index.js";
import { sendError, sendSuccess } from "@/shared/utils/response.js";

const app = express();

app.use(cors({ origin: config.cors.origin }));
app.use(express.json());

app.get("/api/health", async (_req, res) => {
  const databaseUp = await isDatabaseHealthy();

  if (databaseUp) {
    sendSuccess(res, { database: "up" }, "Backend is running");
  } else {
    sendError(res, 503, "Database is unreachable", { database: "down" });
  }
});

if (config.docs.enabled) {
  app.use("/api", createDocsRouter());
}

app.use("/api", routes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
