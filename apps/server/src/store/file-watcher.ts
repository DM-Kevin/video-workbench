import { watch } from "chokidar";
import type { ServerResponse } from "node:http";
export class Events {
  clients = new Map<string, Set<ServerResponse>>();
  send(id: string, name: string, data: unknown = {}) {
    for (const s of this.clients.get(id) ?? [])
      s.write("event: " + name + "\ndata: " + JSON.stringify(data) + "\n\n");
  }
  async connect(id: string, d: string, r: ServerResponse) {
    const clients = this.clients.get(id) ?? new Set();
    this.clients.set(id, clients);
    const timers = new Map<string, NodeJS.Timeout>();
    const watcher = watch([d + "/timeline.json", d + "/assets"], {
      ignoreInitial: true,
      atomic: false,
    }).on("all", (_, p) => {
      const name =
        p === d + "/timeline.json" ? "timeline:updated" : "assets:updated";
      clearTimeout(timers.get(name));
      timers.set(
        name,
        setTimeout(() => this.send(id, name), 150),
      );
    });
    r.on("close", () => {
      clients.delete(r);
      watcher.close();
      timers.forEach(clearTimeout);
    });
    await new Promise<void>((done) => watcher.once("ready", done));
    clients.add(r);
    r.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "X-Accel-Buffering": "no",
    });
    r.write(": ready\n\n");
  }
}
