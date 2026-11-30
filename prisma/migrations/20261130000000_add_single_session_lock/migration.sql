-- AlterTable
ALTER TABLE "user_session" ADD COLUMN "locked_user_id" BIGINT;

-- CreateIndex
-- Existing sessions keep NULL (unlocked), so this cannot fail on current data.
CREATE UNIQUE INDEX "user_session_locked_user_id_key" ON "user_session"("locked_user_id");
