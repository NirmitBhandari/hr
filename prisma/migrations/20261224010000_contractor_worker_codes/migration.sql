DROP INDEX "Worker_companyId_workerCode_key";
CREATE UNIQUE INDEX "Worker_companyId_contractorId_workerCode_key" ON "Worker"("companyId", "contractorId", "workerCode");
