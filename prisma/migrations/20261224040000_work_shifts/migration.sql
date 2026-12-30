CREATE TABLE "WorkShift" (
  "id" UUID NOT NULL,
  "companyId" UUID NOT NULL,
  "workerId" UUID NOT NULL,
  "day" DATE NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMP(3),
  "activeKey" TEXT,
  CONSTRAINT "WorkShift_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WorkShift_activeKey_key" ON "WorkShift"("activeKey");
CREATE INDEX "WorkShift_companyId_workerId_day_idx" ON "WorkShift"("companyId", "workerId", "day");
ALTER TABLE "WorkShift" ADD CONSTRAINT "WorkShift_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkShift" ADD CONSTRAINT "WorkShift_companyId_workerId_fkey" FOREIGN KEY ("companyId", "workerId") REFERENCES "Worker"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
