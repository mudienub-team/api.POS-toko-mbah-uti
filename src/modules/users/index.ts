/**
 * Public API of the users module. Other modules (and `src/routes`, `src/docs`)
 * should import from here instead of reaching into individual files.
 */
export { default as userRoutes } from "./routes/user.routes.js";
export * from "./schemas/user.schema.js";
