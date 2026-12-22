/** Public API of the products module. */
export { default as productRoutes } from "./routes/product.routes.js";
export { default as priceRequestRoutes } from "./routes/price-request.routes.js";
export * from "./schemas/product.schema.js";
export { RecordStatus } from "./constants/statuses.js";
export { lockVariant } from "./utils/locks.js";
export { SELLABLE_PRODUCT_WHERE, SELLABLE_VARIANT_WHERE } from "./utils/sellable.js";
