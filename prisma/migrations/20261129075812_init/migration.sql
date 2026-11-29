-- CreateTable
CREATE TABLE "brand" (
    "brand_id" BIGSERIAL NOT NULL,
    "brand_name" TEXT NOT NULL,

    CONSTRAINT "brand_pkey" PRIMARY KEY ("brand_id")
);

-- CreateTable
CREATE TABLE "category" (
    "category_id" BIGSERIAL NOT NULL,
    "category_name" TEXT NOT NULL,

    CONSTRAINT "category_pkey" PRIMARY KEY ("category_id")
);

-- CreateTable
CREATE TABLE "product" (
    "product_id" BIGSERIAL NOT NULL,
    "category_id" BIGINT NOT NULL,
    "brand_id" BIGINT NOT NULL,
    "product_name" TEXT NOT NULL,
    "product_status" TEXT NOT NULL,

    CONSTRAINT "product_pkey" PRIMARY KEY ("product_id")
);

-- CreateTable
CREATE TABLE "product_variant" (
    "variant_id" BIGSERIAL NOT NULL,
    "product_id" BIGINT NOT NULL,
    "variant_name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "unit_conversion" DECIMAL(18,4) NOT NULL,
    "purchase_price" DECIMAL(18,2) NOT NULL,
    "selling_price" DECIMAL(18,2) NOT NULL,
    "stock_quantity" DECIMAL(18,4) NOT NULL,
    "minimum_stock" DECIMAL(18,4) NOT NULL,
    "variant_status" TEXT NOT NULL,

    CONSTRAINT "product_variant_pkey" PRIMARY KEY ("variant_id")
);

-- CreateTable
CREATE TABLE "supplier" (
    "supplier_id" BIGSERIAL NOT NULL,
    "supplier_name" TEXT NOT NULL,
    "supplier_type" TEXT NOT NULL,
    "contact" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "delivery_time" TEXT,
    "return_policy" TEXT,
    "supplier_status" TEXT NOT NULL,

    CONSTRAINT "supplier_pkey" PRIMARY KEY ("supplier_id")
);

-- CreateTable
CREATE TABLE "supplier_product" (
    "supplier_product_id" BIGSERIAL NOT NULL,
    "supplier_id" BIGINT NOT NULL,
    "variant_id" BIGINT NOT NULL,
    "supplier_price" DECIMAL(18,2) NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "supplier_product_pkey" PRIMARY KEY ("supplier_product_id")
);

-- CreateTable
CREATE TABLE "barcode" (
    "barcode_id" BIGSERIAL NOT NULL,
    "variant_id" BIGINT NOT NULL,
    "barcode_value" TEXT NOT NULL,
    "barcode_source" TEXT,

    CONSTRAINT "barcode_pkey" PRIMARY KEY ("barcode_id")
);

-- CreateTable
CREATE TABLE "product_batch" (
    "batch_id" BIGSERIAL NOT NULL,
    "variant_id" BIGINT NOT NULL,
    "batch_number" TEXT NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "expiration_date" DATE,
    "batch_status" TEXT NOT NULL,

    CONSTRAINT "product_batch_pkey" PRIMARY KEY ("batch_id")
);

-- CreateTable
CREATE TABLE "user_account" (
    "user_id" BIGSERIAL NOT NULL,
    "identity_data" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "account_status" TEXT NOT NULL,

    CONSTRAINT "user_account_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "user_session" (
    "session_id" BIGSERIAL NOT NULL,
    "user_id" BIGINT NOT NULL,
    "session_status" TEXT NOT NULL,
    "started_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_activity_at" TIMESTAMP(6),
    "ended_at" TIMESTAMP(6),

    CONSTRAINT "user_session_pkey" PRIMARY KEY ("session_id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "audit_id" BIGSERIAL NOT NULL,
    "actor_user_id" BIGINT NOT NULL,
    "event_time" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "action_type" TEXT NOT NULL,
    "before_value" TEXT,
    "after_value" TEXT,
    "reason" TEXT,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("audit_id")
);

-- CreateIndex
CREATE INDEX "product_category_id_idx" ON "product"("category_id");

-- CreateIndex
CREATE INDEX "product_brand_id_idx" ON "product"("brand_id");

-- CreateIndex
CREATE INDEX "product_variant_product_id_idx" ON "product_variant"("product_id");

-- CreateIndex
CREATE INDEX "supplier_product_supplier_id_idx" ON "supplier_product"("supplier_id");

-- CreateIndex
CREATE INDEX "supplier_product_variant_id_idx" ON "supplier_product"("variant_id");

-- CreateIndex
CREATE UNIQUE INDEX "barcode_barcode_value_key" ON "barcode"("barcode_value");

-- CreateIndex
CREATE INDEX "barcode_variant_id_idx" ON "barcode"("variant_id");

-- CreateIndex
CREATE INDEX "product_batch_variant_id_idx" ON "product_batch"("variant_id");

-- CreateIndex
CREATE INDEX "product_batch_expiration_date_idx" ON "product_batch"("expiration_date");

-- CreateIndex
CREATE UNIQUE INDEX "user_account_username_key" ON "user_account"("username");

-- CreateIndex
CREATE INDEX "user_session_user_id_idx" ON "user_session"("user_id");

-- CreateIndex
CREATE INDEX "audit_log_actor_user_id_idx" ON "audit_log"("actor_user_id");

-- CreateIndex
CREATE INDEX "audit_log_event_time_idx" ON "audit_log"("event_time");

-- AddForeignKey
ALTER TABLE "product" ADD CONSTRAINT "product_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "category"("category_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product" ADD CONSTRAINT "product_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brand"("brand_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_variant" ADD CONSTRAINT "product_variant_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("product_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_product" ADD CONSTRAINT "supplier_product_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("supplier_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_product" ADD CONSTRAINT "supplier_product_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variant"("variant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "barcode" ADD CONSTRAINT "barcode_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variant"("variant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_batch" ADD CONSTRAINT "product_batch_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variant"("variant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_session" ADD CONSTRAINT "user_session_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "user_account"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
