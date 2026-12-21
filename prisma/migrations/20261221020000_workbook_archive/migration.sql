ALTER TABLE "Contractor" ADD COLUMN "normalHours" INTEGER NOT NULL DEFAULT 8;
CREATE TABLE "WorkbookArchive" (
  "id" UUID NOT NULL,
  "companyId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "sheets" JSONB NOT NULL,
  "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkbookArchive_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "WorkbookArchive_companyId_idx" ON "WorkbookArchive"("companyId");
ALTER TABLE "WorkbookArchive" ADD CONSTRAINT "WorkbookArchive_companyId_fkey"
  FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
