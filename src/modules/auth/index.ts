/**
 * Public API of the auth module. Other modules (and `src/routes`, `src/docs`)
 * should import from here instead of reaching into individual files.
 */
export { default as authRoutes } from "./routes/auth.routes.js";
export { authenticate } from "./middlewares/authenticate.js";
export { revokeUserSessions } from "./services/session.service.js";
export * from "./schemas/auth.schema.js";
