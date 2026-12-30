export type OfflineRoster = { scope: string; month: string; normalHours: number; savedAt: string;
  workers: { id: string; name: string; code: string; attendance: { day: string; status: string; hours: string | null;
    overtimeHours?: string | null; checkIn?: string | null; checkOut?: string | null; remarks?: string | null }[] }[] };
const key = "workforce-offline-roster-v1";
export function readOfflineRoster(): OfflineRoster | null {
  try { return JSON.parse(localStorage.getItem(key) || "null") as OfflineRoster | null; } catch { return null; }
}
export function saveOfflineRoster(roster: OfflineRoster) { localStorage.setItem(key, JSON.stringify(roster)); }
export function clearOfflineRoster() { localStorage.removeItem(key); }
