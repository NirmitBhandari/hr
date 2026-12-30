export type DraftEntry = { workerId: string; status: string; hours: number; overtimeHours?: number;
  checkIn?: string; checkOut?: string; remarks?: string; expected: string };
export type Draft = { id: string; day: string; entries: DraftEntry[] };
const key = (scope: string) => "workforce-attendance-outbox-v2:" + scope;
export function loadDrafts(scope: string): Draft[] {
  try { return JSON.parse(localStorage.getItem(key(scope)) || "[]") as Draft[]; } catch { return []; }
}
export function storeDrafts(scope: string, drafts: Draft[]) { localStorage.setItem(key(scope), JSON.stringify(drafts)); }
export const version = (status?: string, hours?: string | null, overtimeHours?: string | null,
  checkIn?: string | null, checkOut?: string | null, remarks?: string | null) =>
  JSON.stringify([status ?? "NOT_RECORDED", hours == null ? "" : Number(hours), Number(overtimeHours ?? 0),
    checkIn ?? "", checkOut ?? "", remarks ?? ""]);
