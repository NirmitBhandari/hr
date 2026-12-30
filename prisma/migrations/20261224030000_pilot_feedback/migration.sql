CREATE TABLE "PilotFeedback" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    CONSTRAINT "PilotFeedback_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PilotFeedback_companyId_createdAt_idx" ON "PilotFeedback"("companyId", "createdAt");
ALTER TABLE "PilotFeedback" ADD CONSTRAINT "PilotFeedback_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
