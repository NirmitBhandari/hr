import { AsyncLocalStorage } from "node:async_hooks";

export const COMPANY_ID = "20000000-0000-4000-8000-000000000001";
export const CONTRACTOR_ID = "20000000-0000-4000-8000-000000000002";
export const ARCHIVE_ID = "20000000-0000-4000-8000-000000000003";
export type Workspace = { companyId: string; contractorId: string; archiveId: string; actorId?: string };
const storage = new AsyncLocalStorage<Workspace>();
export function workspace(): Workspace {
  return storage.getStore() ?? { companyId: COMPANY_ID, contractorId: CONTRACTOR_ID, archiveId: ARCHIVE_ID };
}
export function inWorkspace<T>(scope: Workspace, fn: () => T): T { return storage.run(scope, fn); }
