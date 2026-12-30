export type WorkerAccessRow = { id: string; code: string; name: string };
export type WorkerAccessStatus = { workerId: string | null; username: string; mustChange: boolean };
export type AccessFilter = "all" | "missing" | "pending" | "ready";

export function workerAccessView(workers: WorkerAccessRow[], list: WorkerAccessStatus[], search: string, filter: AccessFilter) {
  const accounts = new Map(list.map(a => [a.workerId, a]));
  const query = search.trim().toLowerCase();
  const missing = workers.filter(w => !accounts.has(w.id)).length;
  const pending = workers.filter(w => accounts.get(w.id)?.mustChange).length;
  const visible = workers.filter(w => {
    const a = accounts.get(w.id);
    return (w.name + " " + w.code + " " + (a?.username ?? "")).toLowerCase().includes(query) &&
      (filter === "all" || (filter === "missing" && !a) || (filter === "pending" && a?.mustChange) ||
        (filter === "ready" && a && !a.mustChange));
  });
  return { accounts, missing, pending, visible };
}
