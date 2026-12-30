ALTER TABLE "WorkerQuery" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'QUERY';
CREATE TABLE "AdvanceSettlement" (
  "id" UUID NOT NULL, "companyId" UUID NOT NULL, "advanceId" UUID NOT NULL,
  "periodStart" DATE NOT NULL, "amount" DECIMAL(18,2) NOT NULL, "mode" TEXT NOT NULL,
  "reason" TEXT NOT NULL, "actorId" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdvanceSettlement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AdvanceSettlement_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id"),
  CONSTRAINT "AdvanceSettlement_companyId_advanceId_fkey" FOREIGN KEY ("companyId","advanceId") REFERENCES "Advance"("companyId","id")
);
CREATE INDEX "AdvanceSettlement_companyId_periodStart_idx" ON "AdvanceSettlement"("companyId","periodStart");
CREATE TABLE "ImportHistory" (
  "id" UUID NOT NULL, "companyId" UUID NOT NULL, "archiveId" UUID NOT NULL,
  "month" TEXT NOT NULL, "actorId" TEXT NOT NULL, "changes" JSONB NOT NULL,
  "restoredAt" TIMESTAMP(3), "restoredBy" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ImportHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ImportHistory_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id")
);
CREATE INDEX "ImportHistory_companyId_createdAt_idx" ON "ImportHistory"("companyId","createdAt");
