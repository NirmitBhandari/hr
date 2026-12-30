ALTER TABLE "AuthAccount" ADD COLUMN "contractorId" UUID;
ALTER TABLE "WorkbookArchive" ADD COLUMN "contractorId" UUID;
ALTER TABLE "PayRule" ADD COLUMN "contractorId" UUID;
UPDATE "WorkbookArchive" a SET "contractorId" = c.id FROM (
  SELECT DISTINCT ON ("companyId") id, "companyId" FROM "Contractor" ORDER BY "companyId", "createdAt", id
) c WHERE a."companyId" = c."companyId";
UPDATE "ColumnMapping" m SET name = 'Active attendance ' || c.id::text FROM (
  SELECT DISTINCT ON ("companyId") id, "companyId" FROM "Contractor" ORDER BY "companyId", "createdAt", id
) c WHERE m."companyId" = c."companyId" AND m.name = 'Active attendance';
UPDATE "PayRule" a SET "contractorId" = c.id FROM (
  SELECT DISTINCT ON ("companyId") id, "companyId" FROM "Contractor" ORDER BY "companyId", "createdAt", id
) c WHERE a."companyId" = c."companyId";
UPDATE "AuthAccount" a SET "contractorId" = c.id FROM (
  SELECT DISTINCT ON ("companyId") id, "companyId" FROM "Contractor" ORDER BY "companyId", "createdAt", id
) c WHERE a."companyId" = c."companyId" AND a.role = 'CONTRACTOR';
CREATE TABLE "SubscriptionPlan" (
  "id" UUID PRIMARY KEY, "name" TEXT NOT NULL UNIQUE, "workerLimit" INTEGER NOT NULL,
  "contractorLimit" INTEGER NOT NULL, "monthlyPrice" DECIMAL(18,2), "yearlyPrice" DECIMAL(18,2), "active" BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE "CompanySubscription" (
  "companyId" UUID PRIMARY KEY REFERENCES "Company"(id), "planId" UUID NOT NULL REFERENCES "SubscriptionPlan"(id),
  "cycle" TEXT NOT NULL, "status" TEXT NOT NULL, "periodStart" DATE NOT NULL, "periodEnd" DATE NOT NULL
);
CREATE TABLE "SubscriptionPayment" (
  "id" UUID PRIMARY KEY, "companyId" UUID NOT NULL REFERENCES "Company"(id), "planId" UUID NOT NULL,
  "cycle" TEXT NOT NULL, "amount" DECIMAL(18,2) NOT NULL, "reference" TEXT NOT NULL, "paidOn" DATE NOT NULL,
  "periodStart" DATE NOT NULL, "periodEnd" DATE NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("companyId", "reference")
);
CREATE TABLE "SubscriptionRequest" (
  "id" UUID PRIMARY KEY, "companyId" UUID NOT NULL REFERENCES "Company"(id), "planId" UUID NOT NULL REFERENCES "SubscriptionPlan"(id),
  "cycle" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'PENDING', "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "PlatformAdmin" ("id" UUID PRIMARY KEY, "username" TEXT NOT NULL UNIQUE, "password" TEXT NOT NULL);
CREATE TABLE "PlatformSession" ("tokenHash" TEXT PRIMARY KEY, "adminId" UUID NOT NULL REFERENCES "PlatformAdmin"(id) ON DELETE CASCADE, "expiresAt" TIMESTAMP(3) NOT NULL);
INSERT INTO "SubscriptionPlan" (id, name, "workerLimit", "contractorLimit") VALUES
 ('10000000-0000-4000-8000-000000000001', 'Starter', 50, 2),
 ('10000000-0000-4000-8000-000000000002', 'Business', 250, 10),
 ('10000000-0000-4000-8000-000000000003', 'Enterprise', 1000, 50);
-- Existing workspaces retain access during the initial 30-day setup period.
INSERT INTO "CompanySubscription" ("companyId", "planId", cycle, status, "periodStart", "periodEnd")
 SELECT id, '10000000-0000-4000-8000-000000000003', 'MONTHLY', 'TRIAL', CURRENT_DATE, CURRENT_DATE + 30 FROM "Company";
