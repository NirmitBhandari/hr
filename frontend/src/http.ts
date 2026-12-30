export async function requestJson(path: string, body?: unknown) {
  let response: Response;
  const contractor = sessionStorage.getItem("workspaceContractor") || "";
  const headers: Record<string, string> = contractor ? { "X-Contractor-Id": contractor } : {};
  try {
    response = await fetch(path, body === undefined ? { headers } : {
      method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
  } catch { throw new Error("Cannot reach the dashboard server. Check that npm run dev is running."); }
  const text = await response.text();
  let data: any;
  try { data = text.trim() ? JSON.parse(text) : null; }
  catch { data = null; }
  if (!data || typeof data !== "object") {
    throw new Error(response.status === 404 || response.ok ?
      "The server returned an unexpected response. Stop it with Ctrl+C and restart npm run dev." :
      `The server returned HTTP ${response.status}. Restart the dashboard and try again.`);
  }
  if (!response.ok) throw new Error(data.error || `Request failed (HTTP ${response.status}).`);
  return data;
}
