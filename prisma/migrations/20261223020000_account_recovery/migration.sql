ALTER TABLE "AuthAccount" ADD COLUMN "recoveryEmail" TEXT,
  ADD COLUMN "resetTokenHash" TEXT,
  ADD COLUMN "resetExpiresAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "AuthAccount_resetTokenHash_key" ON "AuthAccount"("resetTokenHash");
