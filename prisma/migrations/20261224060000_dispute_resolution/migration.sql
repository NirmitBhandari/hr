ALTER TABLE "WorkerQuery" ADD COLUMN "resolutionType" TEXT,
ADD COLUMN "correctionRunId" UUID,
ADD COLUMN "reopenedAt" TIMESTAMP(3);
