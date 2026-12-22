-- Names are unique regardless of letter case and surrounding spaces.
-- Prisma cannot express an index on an expression, so it is defined here.
-- This fails if duplicates already exist; merge them first.
CREATE UNIQUE INDEX "category_name_unique" ON "category"(lower(btrim("category_name")));
CREATE UNIQUE INDEX "brand_name_unique" ON "brand"(lower(btrim("brand_name")));
