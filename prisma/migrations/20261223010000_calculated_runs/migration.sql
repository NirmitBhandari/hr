CREATE TABLE "CalculatedRun" (
  "id" UUID NOT NULL, "companyId" UUID NOT NULL, "contractorId" UUID NOT NULL,
  "ruleId" UUID NOT NULL, "periodStart" DATE NOT NULL, "fingerprint" TEXT NOT NULL,
  "reason" TEXT NOT NULL, "actorId" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CalculatedRun_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CalculatedRun_companyId_id_key" ON "CalculatedRun"("companyId", "id");
CREATE INDEX "CalculatedRun_companyId_contractorId_periodStart_idx" ON "CalculatedRun"("companyId", "contractorId", "periodStart");
CREATE TABLE "CalculatedLine" (
  "id" UUID NOT NULL, "companyId" UUID NOT NULL, "runId" UUID NOT NULL, "workerId" UUID NOT NULL,
  "gross" DECIMAL(18,2) NOT NULL, "net" DECIMAL(18,2) NOT NULL, "breakdown" JSONB NOT NULL,
  CONSTRAINT "CalculatedLine_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CalculatedLine_companyId_runId_workerId_key" ON "CalculatedLine"("companyId", "runId", "workerId");
ALTER TABLE "CalculatedRun" ADD CONSTRAINT "CalculatedRun_companyId_fkey"
  FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CalculatedRun" ADD CONSTRAINT "CalculatedRun_companyId_contractorId_fkey"
  FOREIGN KEY ("companyId","contractorId") REFERENCES "Contractor"("companyId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CalculatedRun" ADD CONSTRAINT "CalculatedRun_companyId_ruleId_fkey"
  FOREIGN KEY ("companyId","ruleId") REFERENCES "PayRule"("companyId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CalculatedLine" ADD CONSTRAINT "CalculatedLine_companyId_fkey"
  FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CalculatedLine" ADD CONSTRAINT "CalculatedLine_companyId_runId_fkey"
  FOREIGN KEY ("companyId","runId") REFERENCES "CalculatedRun"("companyId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CalculatedLine" ADD CONSTRAINT "CalculatedLine_companyId_workerId_fkey"
  FOREIGN KEY ("companyId","workerId") REFERENCES "Worker"("companyId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
