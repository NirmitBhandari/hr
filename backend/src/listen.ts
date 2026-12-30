import type { Express } from "express";
import type { Server } from "node:http";

export async function listenWithFallback(app: Express, host: string, requestedPort: number, attempts = 20): Promise<Server> {
  for (let offset = 0; offset < attempts; offset++) {
    const port = requestedPort + offset;
    if (port > 65535) break;
    const server = app.listen(port, host);
    const result = await new Promise<"listening" | "busy">((resolve, reject) => {
      server.once("listening", () => resolve("listening"));
      server.once("error", error => {
        if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") resolve("busy");
        else reject(error);
      });
    });
    if (result === "listening") {
      console.log(`Workforce server listening on http://${host}:${port}${port === requestedPort ? "" : ` (port ${requestedPort} was busy)`}`);
      return server;
    }
    await new Promise<void>((resolve, reject) => server.close(error => {
      if (!error || (error as NodeJS.ErrnoException).code === "ERR_SERVER_NOT_RUNNING") resolve();
      else reject(error);
    }));
  }
  throw new Error(`No available port found between ${requestedPort} and ${Math.min(65535, requestedPort + attempts - 1)}.`);
}
