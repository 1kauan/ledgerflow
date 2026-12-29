import { audit, type Tx, type DB } from "./db";
import { type Action, type Payment, type Principal, Problem, transition } from "./domain";
import type { z } from "zod";
import type { input } from "./domain";

export async function register(
  tx: Tx,
  who: Principal,
  table: "customers" | "plans" | "subscriptions",
  data: z.infer<typeof input.customers | typeof input.plans | typeof input.subscriptions>,
) {
  const [row] = await tx`INSERT INTO ${tx(table)} ${tx({ ...data, org: who.org })} RETURNING *`;
  await audit(tx, who, table + ".created", row.id);
  return row;
}
export async function change(tx: Tx, who: Principal, id: string, action: Action) {
  const [sub] = await tx<
    { status: string }[]
  >`SELECT status FROM subscriptions WHERE org=${who.org} AND id=${id} FOR UPDATE`;
  if (!sub) throw new Problem(404, "not_found");
  const state = transition(sub.status, action);
  const [row] =
    await tx`UPDATE subscriptions SET status=${state} WHERE org=${who.org} AND id=${id} RETURNING *`;
  await audit(tx, who, "subscription." + state, id);
  return row;
}
// Each period starts on the first UTC day of a calendar month or year.
export async function issue(tx: Tx, who: Principal, id: string) {
  const [sub] = await tx<
    { status: string; cents: number; period: string }[]
  >`SELECT s.status,p.cents, date_trunc(CASE WHEN p.cadence='annual' THEN 'year' ELSE 'month' END,now())::date::text AS period
 FROM subscriptions s JOIN plans p ON (p.org,p.id)=(s.org,s.plan_id)
 WHERE s.org=${who.org} AND s.id=${id} FOR UPDATE OF s`;
  if (!sub) throw new Problem(404, "not_found");
  if (sub.status !== "active") throw new Problem(409, "inactive_subscription");
  const [row] =
    await tx`INSERT INTO invoices(org,subscription_id,cents,period) VALUES (${who.org},${id},${sub.cents},${sub.period})
 ON CONFLICT(org,subscription_id,period) DO NOTHING RETURNING *`;
  if (!row) throw new Problem(409, "already_issued");
  await audit(tx, who, "invoice.issued", row.id);
  return row;
}
// A restart catches up the current calendar period only. No retroactive debt.
export async function renew(db: DB) {
  return db.begin(async (tx) => {
    const due = await tx<
      { id: string; org: string }[]
    >`SELECT s.id,s.org FROM subscriptions s JOIN plans p ON (p.org,p.id)=(s.org,s.plan_id)
 WHERE s.status='active' AND NOT EXISTS(SELECT FROM invoices i WHERE (i.org,i.subscription_id)=(s.org,s.id)
 AND i.period=date_trunc(CASE WHEN p.cadence='annual' THEN 'year' ELSE 'month' END, now())::date)
 AND s.created_at < date_trunc(CASE WHEN p.cadence='annual' THEN 'year' ELSE 'month' END, now())
 ORDER BY s.id LIMIT 25 FOR UPDATE OF s SKIP LOCKED`;
    for (const s of due) await issue(tx, { org: s.org, id: null }, s.id);
    return due.length;
  });
}
export async function pay(
  tx: Tx,
  who: Principal,
  p: Payment,
  source: "dashboard" | "worker" | "webhook",
) {
  const [invoice] = await tx<
    { status: string }[]
  >`SELECT status FROM invoices WHERE org=${who.org} AND id=${p.invoice_id} FOR UPDATE`;
  if (!invoice) throw new Problem(404, "not_found");
  const [previous] = await tx<
    (Payment & { id: string })[]
  >`SELECT * FROM payments WHERE org=${who.org} AND source=${source} AND request_id=${p.request_id}`;
  if (previous) {
    if (previous.invoice_id !== p.invoice_id || previous.outcome !== p.outcome)
      throw new Problem(409, "key_conflict");
    return { ...previous, duplicate: true };
  }
  if (invoice.status === "paid") throw new Problem(409, "already_paid");
  const [row] = await tx`INSERT INTO payments ${tx({ ...p, org: who.org, source })} RETURNING *`;
  if (p.outcome === "approved")
    await tx`UPDATE invoices SET status='paid' WHERE org=${who.org} AND id=${p.invoice_id}`;
  await audit(tx, who, source + "." + p.outcome, p.invoice_id);
  return { ...row, duplicate: false };
}
