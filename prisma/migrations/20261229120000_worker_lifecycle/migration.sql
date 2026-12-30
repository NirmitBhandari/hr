CREATE TYPE "EmploymentType" AS ENUM ('UNSPECIFIED', 'TEMPORARY', 'PERMANENT');
CREATE TYPE "TemporaryLabourType" AS ENUM ('REUSABLE', 'ONE_DAY');

ALTER TABLE "Worker"
  ADD COLUMN "fatherName" TEXT,
  ADD COLUMN "mobile" TEXT,
  ADD COLUMN "department" TEXT,
  ADD COLUMN "designation" TEXT,
  ADD COLUMN "wageCategory" TEXT,
  ADD COLUMN "employmentType" "EmploymentType" NOT NULL DEFAULT 'UNSPECIFIED',
  ADD COLUMN "temporaryType" "TemporaryLabourType",
  ADD COLUMN "employmentStatus" TEXT NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE "Worker"
  ADD COLUMN "entryDate" DATE,
  ADD COLUMN "worksiteId" UUID,
  ADD COLUMN "piiCiphertext" TEXT,
  ADD COLUMN "piiFingerprints" JSONB,
  ADD COLUMN "piiMasked" JSONB;

CREATE TABLE "WorkerEmploymentPeriod" (
  "id" UUID NOT NULL,
  "companyId" UUID NOT NULL,
  "workerId" UUID NOT NULL,
  "type" "EmploymentType" NOT NULL,
  "workerCode" TEXT NOT NULL,
  "startsOn" DATE NOT NULL,
  "endsOn" DATE,
  "rateBasis" "RateBasis" NOT NULL,
  "rateAmount" DECIMAL(30,16) NOT NULL,
  "wageCategory" TEXT,
  "department" TEXT,
  "designation" TEXT,
  "reason" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkerEmploymentPeriod_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WorkerEmploymentPeriod_companyId_id_key" ON "WorkerEmploymentPeriod"("companyId", "id");
CREATE UNIQUE INDEX "WorkerEmploymentPeriod_companyId_workerId_startsOn_key" ON "WorkerEmploymentPeriod"("companyId", "workerId", "startsOn");
CREATE INDEX "WorkerEmploymentPeriod_companyId_workerId_startsOn_idx" ON "WorkerEmploymentPeriod"("companyId", "workerId", "startsOn");
ALTER TABLE "WorkerEmploymentPeriod" ADD CONSTRAINT "WorkerEmploymentPeriod_companyId_fkey"
  FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkerEmploymentPeriod" ADD CONSTRAINT "WorkerEmploymentPeriod_companyId_workerId_fkey"
  FOREIGN KEY ("companyId", "workerId") REFERENCES "Worker"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Worker" ADD CONSTRAINT "Worker_companyId_worksiteId_fkey"
  FOREIGN KEY ("companyId", "worksiteId") REFERENCES "Worksite"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
