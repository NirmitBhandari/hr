ALTER TABLE "CalculatedRun" ADD COLUMN "staleAt" TIMESTAMP(3), ADD COLUMN "staleReason" TEXT;
ALTER TABLE "Payroll" ADD COLUMN "staleAt" TIMESTAMP(3), ADD COLUMN "staleReason" TEXT;
