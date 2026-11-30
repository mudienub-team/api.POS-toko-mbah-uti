import { Router } from "express";
import swaggerUi from "swagger-ui-express";
import { buildOpenApiDocument } from "@/docs/openapi.js";

/** Swagger UI di `/api/docs` dan spec mentah di `/api/docs.json`. */
export function createDocsRouter(): Router {
  const router = Router();
  const document = buildOpenApiDocument();

  router.get("/docs.json", (_req, res) => {
    res.json(document);
  });
  router.use(
    "/docs",
    swaggerUi.serve,
    swaggerUi.setup(document, {
      customSiteTitle: "API POS Toko Mbah Uti",
      swaggerOptions: { persistAuthorization: true },
    }),
  );

  return router;
}
