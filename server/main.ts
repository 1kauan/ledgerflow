import { connect, migrate } from "./db";
import { renew } from "./billing";
import { runOne } from "./jobs";
import { createApp } from "./app";
import { seed } from "./setup";

const db = connect();
const app = createApp(db, process.env.WEBHOOK_SECRET ?? "");
await migrate(db);
if (process.env.DEMO_SEED === "true") await seed(db);
const server = Bun.serve({
  hostname: process.env.HOST ?? "127.0.0.1",
  port: Number(process.env.PORT ?? 3000),
  fetch: app.fetch,
  maxRequestBodySize: 1048576,
});
console.log("LedgerFlow listening on port", server.port);
const interval = Number(process.env.WORKER_MS ?? 5000);
let stopping = false;
async function tick() {
  try {
    await renew(db);
    for (let i = 0; i < 10 && !stopping; i++) if (!(await runOne(db))) break;
  } catch {
    console.error(JSON.stringify({ event: "worker_error" }));
  }
  if (!stopping) setTimeout(tick, interval).unref();
}
if (interval >= 500) void tick();
async function stop() {
  stopping = true;
  await server.stop();
  await db.end({ timeout: 5 });
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
