import { sign, uuid } from "../server/domain";
const [, , org, invoice_id, request_id = crypto.randomUUID()] = Bun.argv;
const raw = JSON.stringify({
  org: uuid.parse(org),
  invoice_id: uuid.parse(invoice_id),
  request_id: uuid.parse(request_id),
  outcome: "approved",
});
const time = Math.floor(Date.now() / 1000).toString();
const key = process.env.WEBHOOK_SECRET;
if (!key) throw Error("Missing WEBHOOK_SECRET");
const r = await fetch("http://127.0.0.1:" + (process.env.PORT ?? 3000) + "/api/webhooks", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Timestamp": time,
    "X-Signature": sign(key, time, raw),
  },
  body: raw,
});
console.log(r.status, await r.json());
if (!r.ok) process.exitCode = 1;
