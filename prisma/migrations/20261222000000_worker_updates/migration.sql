ALTER TABLE "Worker" ADD COLUMN "whatsappPhone" TEXT, ADD COLUMN "whatsappConsentAt" TIMESTAMP(3);
ALTER TABLE "WorkerQuery" ADD COLUMN "response" TEXT, ADD COLUMN "resolvedAt" TIMESTAMP(3);
CREATE TABLE "Notification" (
  "id" UUID NOT NULL,
  "companyId" UUID NOT NULL,
  "workerId" UUID NOT NULL,
  "eventKey" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "providerId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sentAt" TIMESTAMP(3),
  CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Notification_companyId_eventKey_key" ON "Notification"("companyId","eventKey");
CREATE INDEX "Notification_companyId_status_idx" ON "Notification"("companyId","status");
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_companyId_workerId_fkey"
  FOREIGN KEY ("companyId","workerId") REFERENCES "Worker"("companyId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
