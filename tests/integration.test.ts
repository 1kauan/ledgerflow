import { beforeAll, afterAll, test, expect } from "bun:test";
import { createApp } from "../server/app";
import { connect, migrate } from "../server/db";
import { seed } from "../server/setup";
import { sign } from "../server/domain";
import { runOne } from "../server/jobs";
import { renew, register } from "../server/billing";

const schema = "lf_test_" + crypto.randomUUID().replaceAll("-", "");
const root = connect();
const db = connect(schema);
const secret = crypto.randomUUID();
const app = createApp(db, secret, false);
async function request(
  path: string,
  data?: unknown,
  cookie = admin,
  extra: Record<string, string> = {},
) {
  const res = await app.request("/api/" + path, {
    method: data === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie, ...extra },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const json = await res.json();
  return { status: res.status, json, cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "" };
}
async function login(email: string) {
  const r = await request("login", { email, password: "ledger-demo" }, "");
  expect(r.status).toBe(200);
  return r.cookie;
}
let admin = "",
  viewer = "",
  other = "",
  org = "";
beforeAll(async () => {
  await root`CREATE SCHEMA ${root(schema)}`;
  await migrate(db);
  await migrate(db);
  await seed(db);
  await seed(db);
  admin = await login("admin@orbita.test");
  viewer = await login("viewer@nebula.test");
  other = await login("admin@nebula.test");
  org = (await request("me")).json.org;
}, 20000);
afterAll(async () => {
  await db.end();
  await root`DROP SCHEMA IF EXISTS ${root(schema)} CASCADE`;
  await root.end();
});
async function makeSub(cadence = "monthly", cents = 1200) {
  const name = crypto.randomUUID();
  const cust = await request("customers", { name, email: name + "@example.test" });
  const plan = await request("plans", { name, cadence, cents });
  const sub = await request("subscriptions", { plan_id: plan.json.id, customer_id: cust.json.id });
  expect(sub.status).toBe(200);
  return sub.json.id as string;
}
async function makeInvoice() {
  const invoice = await request("invoices", { subscription_id: await makeSub() });
  expect(invoice.status).toBe(200);
  return invoice.json.id as string;
}
test("login, roles, sessions, pagination and validation", async () => {
  expect((await request("me", undefined, "")).status).toBe(401);
  expect((await request("login", { email: "admin@nebula.test", password: "bad" })).status).toBe(
    401,
  );
  expect((await request("plans", {}, viewer)).status).toBe(403);
  expect((await request("plans?limit=2", undefined, viewer)).json.has_more).toBe(true);
  expect((await request("plans?limit=101")).status).toBe(400);
  expect(
    (await request("customers", { org, name: "fake", email: "demo@example.test" })).status,
  ).toBe(400);
  const session = await login("admin@orbita.test");
  await request("logout", {}, session);
  expect((await request("me", undefined, session)).status).toBe(401);
});
test("tenant boundary for lists, keys and writes", async () => {
  const id = await makeSub();
  expect((await request("subscriptions?q=" + id, undefined, other)).json.items).toHaveLength(0);
  expect((await request("invoices", { subscription_id: id }, other)).status).toBe(404);
  expect(
    (await request("subscriptions/" + id + "/transition", { action: "pause" }, other)).status,
  ).toBe(404);
  const foreign = (await request("plans", undefined, other)).json.items[0];
  const customer = (await request("customers")).json.items[0];
  expect(
    (await request("subscriptions", { customer_id: customer.id, plan_id: foreign.id })).status,
  ).toBe(404);
});
test("8 concurrent issuers, one invoice and one audit event", async () => {
  const id = await makeSub();
  const res = await Promise.all(
    Array.from({ length: 8 }, () => request("invoices", { subscription_id: id })),
  );
  expect(res.filter((x) => x.status === 200)).toHaveLength(1);
  expect(res.filter((x) => x.status === 409)).toHaveLength(7);
  const inv = res.find((x) => x.status === 200)?.json.id;
  expect(await db`SELECT id FROM events WHERE entity_id=${inv}`).toHaveLength(1);
});
test("payment idempotency, conflicting replay and concurrent approvals", async () => {
  const invoice_id = await makeInvoice();
  const body = { invoice_id, outcome: "declined", request_id: crypto.randomUUID() };
  expect((await request("payments", body)).json.duplicate).toBe(false);
  expect((await request("payments", body)).json.duplicate).toBe(true);
  expect((await request("payments", { ...body, outcome: "pending" })).status).toBe(409);
  const pair = await Promise.all(
    [1, 2].map(() =>
      request("payments", { invoice_id, outcome: "approved", request_id: crypto.randomUUID() }),
    ),
  );
  expect(pair.map((x) => x.status).sort()).toEqual([200, 409]);
  expect(await db`SELECT id FROM payments WHERE invoice_id=${invoice_id}`).toHaveLength(2);
});
test("webhook rejects forged payload and deduplicates concurrent delivery", async () => {
  const invoice_id = await makeInvoice();
  const body = { org, invoice_id, outcome: "approved", request_id: crypto.randomUUID() };
  const t = Math.floor(Date.now() / 1000).toString();
  const headers = { "X-Timestamp": t, "X-Signature": sign(secret, t, JSON.stringify(body)) };
  expect((await request("webhooks", { ...body, outcome: "pending" }, "", headers)).status).toBe(
    401,
  );
  const pair = await Promise.all([1, 2].map(() => request("webhooks", body, "", headers)));
  expect(pair.map((x) => x.json.duplicate).sort()).toEqual([false, true]);
  expect(await db`SELECT id FROM payments WHERE invoice_id=${invoice_id}`).toHaveLength(1);
});
test("pause, resume, cancel and automatic renewal", async () => {
  const id = await makeSub();
  const action = (action: string) => request("subscriptions/" + id + "/transition", { action });
  await action("pause");
  expect((await request("invoices", { subscription_id: id })).status).toBe(409);
  await db`UPDATE subscriptions SET created_at=now()-interval '2 months' WHERE id=${id}`;
  await renew(db);
  expect(await db`SELECT id FROM invoices WHERE subscription_id=${id}`).toHaveLength(0);
  expect((await action("resume")).status).toBe(200);
  await renew(db);
  await renew(db);
  expect(await db`SELECT id FROM invoices WHERE subscription_id=${id}`).toHaveLength(1);
  expect((await action("cancel")).status).toBe(200);
  expect((await action("resume")).status).toBe(409);
  expect((await request("invoices", { subscription_id: id })).status).toBe(409);
});
test("durable backoff, exhaustion, replay, competing workers", async () => {
  const invoice_id = await makeInvoice();
  const data = { invoice_id, simulate_fault: true };
  const id = (await request("jobs", data)).json.id;
  expect((await request("jobs", data)).status).toBe(409);
  const path = "jobs/" + id + "/replay";
  expect((await request(path, {})).status).toBe(409);
  for (let n = 1; n <= 3; n++) {
    const job = await runOne(db);
    expect(job?.attempts).toBe(n);
    expect(job?.status).toBe(n === 3 ? "failed" : "queued");
    expect(await runOne(db)).toBeNull();
    await db`UPDATE jobs SET run_at=now() WHERE id=${id}`;
  }
  expect((await request(path, {}, other)).status).toBe(404);
  expect((await request(path, {})).status).toBe(200);
  const results = await Promise.all([runOne(db), runOne(db)]);
  expect(results.filter((x) => x?.status === "done")).toHaveLength(1);
  expect((await request(path, {})).status).toBe(409);
  expect(await db`SELECT id FROM payments WHERE invoice_id=${invoice_id}`).toHaveLength(1);
});
test("already settled jobs are skipped", async () => {
  const invoice_id = await makeInvoice();
  await request("jobs", { invoice_id, simulate_fault: false });
  await request("payments", { invoice_id, request_id: crypto.randomUUID(), outcome: "approved" });
  expect((await runOne(db))?.status).toBe("skipped");
});
test("rollback removes both customer and audit record", async () => {
  const email = crypto.randomUUID() + "@example.test";
  let id = "";
  await expect(
    db.begin(async (tx) => {
      const row = await register(tx, { org, id: null }, "customers", { name: "Rollback", email });
      id = row.id;
      throw Error("rollback");
    }),
  ).rejects.toThrow("rollback");
  expect(id).toBeTruthy();
  expect(await db`SELECT id FROM events WHERE entity_id=${id}`).toHaveLength(0);
  expect(await db`SELECT id FROM customers WHERE id=${id}`).toHaveLength(0);
});
test("annual MRR and chart buckets", async () => {
  const before = (await request("dashboard")).json;
  await makeSub("annual", 12000);
  const after = (await request("dashboard?days=7")).json;
  expect(after.mrr - before.mrr).toBe(1000);
  expect(after.series).toHaveLength(7);
});
test("pending attempt remains in history after approval and affects no failure denominator", async () => {
  const invoice_id = await makeInvoice();
  const before = (await request("dashboard")).json;
  const attempt = { invoice_id, outcome: "pending", request_id: crypto.randomUUID() };
  expect((await request("payments", attempt)).status).toBe(200);
  const mid = (await request("dashboard")).json;
  expect(mid.failure).toBe(before.failure);
  expect(mid.pending).toBe(before.pending + 1);
  expect(mid.balance).toBe(before.balance);
  expect(
    (
      await request("payments", {
        invoice_id,
        outcome: "approved",
        request_id: crypto.randomUUID(),
      })
    ).status,
  ).toBe(200);
  expect((await request("payments", attempt)).json.duplicate).toBe(true);
  const after = (await request("dashboard")).json;
  expect(after.balance).toBe(mid.balance - 1200);
  expect(after.approved).toBe(mid.approved + 1);
  expect((await request("payments?q=" + invoice_id)).json.items).toHaveLength(2);
});
test("public HTTP surface, cookie flags, body size and cross-site defense", async () => {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch });
  try {
    const base = server.url.origin;
    const spec = await (await fetch(base + "/openapi.json")).json();
    expect(
      spec.paths["/plans"].post.responses["200"].content["application/json"].schema.properties.cents
        .type,
    ).toBe("integer");
    const login = await fetch(base + "/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "admin@orbita.test", password: "ledger-demo" }),
    });
    const cookie = login.headers.get("Set-Cookie") ?? "";
    expect(cookie).toContain("HttpOnly");
    expect(cookie.toLowerCase()).toContain("samesite=strict");
    const me = await fetch(base + "/api/me", { headers: { cookie: cookie.split(";")[0] } });
    expect(me.status).toBe(200);
    expect(await me.text()).not.toContain("password");
    expect((await request("plans", {}, admin, { "Sec-Fetch-Site": "cross-site" })).status).toBe(
      400,
    );
    expect((await request("customers", { name: "a".repeat(16500) })).status).toBe(413);
  } finally {
    await server.stop(true);
  }
});
test("settlement and event roll back together if a transaction fails after payment", async () => {
  const invoice_id = await makeInvoice();
  const { pay } = await import("../server/billing");
  await expect(
    db.begin(async (tx) => {
      await pay(
        tx,
        { id: null, org },
        { invoice_id, outcome: "approved", request_id: crypto.randomUUID() },
        "worker",
      );
      throw Error("failure after settlement");
    }),
  ).rejects.toThrow("failure after settlement");
  expect(await db`SELECT id FROM payments WHERE invoice_id=${invoice_id}`).toHaveLength(0);
  expect(
    await db`SELECT id FROM events WHERE entity_id=${invoice_id} AND kind='worker.approved'`,
  ).toHaveLength(0);
  const [invoice] = await db`SELECT status FROM invoices WHERE id=${invoice_id}`;
  expect(invoice.status).toBe("open");
});
