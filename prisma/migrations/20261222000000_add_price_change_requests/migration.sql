CREATE TABLE "price_change_requests" (
    "request_id" BIGSERIAL NOT NULL,
    "variant_id" BIGINT NOT NULL,
    "current_price" DECIMAL(18,2) NOT NULL,
    "proposed_price" DECIMAL(18,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "requested_by" BIGINT NOT NULL,
    "requested_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_by" BIGINT,
    "reviewed_at" TIMESTAMP(6),
    "rejection_reason" TEXT,

    CONSTRAINT "price_change_requests_pkey" PRIMARY KEY ("request_id"),
    CONSTRAINT "price_change_requests_proposed_price_check" CHECK ("proposed_price" > 0)
);

CREATE INDEX "price_change_requests_variant_id_idx" ON "price_change_requests"("variant_id");
CREATE INDEX "price_change_requests_status_idx" ON "price_change_requests"("status");

-- Only one open request per variant, even when two requests race.
CREATE UNIQUE INDEX "price_change_requests_one_pending_per_variant"
    ON "price_change_requests"("variant_id") WHERE "status" = 'PENDING';

ALTER TABLE "price_change_requests" ADD CONSTRAINT "price_change_requests_variant_id_fkey"
    FOREIGN KEY ("variant_id") REFERENCES "product_variant"("variant_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "price_change_requests" ADD CONSTRAINT "price_change_requests_requested_by_fkey"
    FOREIGN KEY ("requested_by") REFERENCES "user_account"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "price_change_requests" ADD CONSTRAINT "price_change_requests_reviewed_by_fkey"
    FOREIGN KEY ("reviewed_by") REFERENCES "user_account"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;
