CREATE TABLE "KnowledgeDocument" (
  "id" UUID NOT NULL,
  "companyId" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "approved" BOOLEAN NOT NULL DEFAULT false,
  "state" TEXT,
  "sector" TEXT,
  "effectiveFrom" DATE,
  "effectiveTo" DATE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "KnowledgeDocument_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "KnowledgeDocument_companyId_id_key" ON "KnowledgeDocument"("companyId", "id");
CREATE UNIQUE INDEX "KnowledgeDocument_companyId_source_key" ON "KnowledgeDocument"("companyId", "source");
CREATE TABLE "KnowledgeChunk" (
  "id" UUID NOT NULL,
  "companyId" UUID NOT NULL,
  "documentId" UUID NOT NULL,
  "position" INTEGER NOT NULL,
  "text" TEXT NOT NULL,
  "embedding" JSONB,
  "model" TEXT,
  CONSTRAINT "KnowledgeChunk_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "KnowledgeChunk_companyId_documentId_position_key" ON "KnowledgeChunk"("companyId", "documentId", "position");
ALTER TABLE "KnowledgeDocument" ADD CONSTRAINT "KnowledgeDocument_companyId_fkey"
  FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "KnowledgeChunk" ADD CONSTRAINT "KnowledgeChunk_companyId_documentId_fkey"
  FOREIGN KEY ("companyId", "documentId") REFERENCES "KnowledgeDocument"("companyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "AuthAccount" (
  "id" UUID NOT NULL, "companyId" UUID NOT NULL, "username" TEXT NOT NULL,
  "role" TEXT NOT NULL, "workerId" UUID, "password" TEXT NOT NULL,
  "mustChange" BOOLEAN NOT NULL DEFAULT true, "failures" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil" TIMESTAMP(3), CONSTRAINT "AuthAccount_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AuthAccount_companyId_username_key" ON "AuthAccount"("companyId", "username");
ALTER TABLE "AuthAccount" ADD CONSTRAINT "AuthAccount_companyId_fkey"
  FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TABLE "AuthSession" (
  "tokenHash" TEXT NOT NULL, "accountId" UUID NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("tokenHash")
);
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_accountId_fkey"
  FOREIGN KEY ("accountId") REFERENCES "AuthAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
