import type { DB } from "./db";
export const resources = [
  "customers",
  "plans",
  "subscriptions",
  "invoices",
  "payments",
  "events",
  "jobs",
] as const;
export type Resource = (typeof resources)[number];

export async function list(
  sql: DB,
  org: string,
  resource: Resource,
  page: number,
  limit: number,
  q: string,
) {
  const from = {
    customers: sql`SELECT * FROM customers WHERE org=${org}`,
    plans: sql`SELECT * FROM plans WHERE org=${org}`,
    subscriptions: sql`SELECT s.*,c.name AS customer,p.name AS plan,p.cents,p.cadence FROM subscriptions s
 JOIN customers c ON (s.org,s.customer_id)=(c.org,c.id)
 JOIN plans p ON (s.org,s.plan_id)=(p.org,p.id) WHERE s.org=${org}`,
    invoices: sql`SELECT i.*,c.name AS customer,p.name AS plan FROM invoices i
 JOIN subscriptions s ON (s.org,s.id)=(i.org,i.subscription_id)
 JOIN customers c ON (s.org,s.customer_id)=(c.org,c.id)
 JOIN plans p ON (s.org,s.plan_id)=(p.org,p.id) WHERE i.org=${org}`,
    payments: sql`SELECT a.*,i.number,i.cents FROM payments a JOIN invoices i ON (a.org,a.invoice_id)=(i.org,i.id) WHERE a.org=${org}`,
    jobs: sql`SELECT j.*,i.number FROM jobs j JOIN invoices i ON (j.org,j.invoice_id)=(i.org,i.id) WHERE j.org=${org}`,
    events: sql`SELECT * FROM events WHERE org=${org}`,
  };
  const rows = await sql`SELECT * FROM (${from[resource]}) AS item
 WHERE ${q}::text='' OR strpos(lower(row_to_json(item)::text),lower(${q}))>0
 ORDER BY created_at DESC,id LIMIT ${limit + 1} OFFSET ${(page - 1) * limit}`;
  return { items: rows.slice(0, limit), page, has_more: rows.length > limit };
}
export async function dashboard(sql: DB, org: string, days: number) {
  const [metrics] = await sql<
    { outstanding: number; balance: number; active: number; mrr: number }[]
  >`SELECT
 (SELECT count(*)::int FROM invoices WHERE org=${org} AND status='open') AS outstanding,
 (SELECT coalesce(sum(cents),0)::float8 FROM invoices WHERE org=${org} AND status='open') AS balance,
 count(*)::int AS active,coalesce(round(sum(CASE WHEN cadence='annual' THEN p.cents::numeric/12 ELSE p.cents END)),0)::float8 AS mrr
 FROM subscriptions s JOIN plans p ON (s.org,s.plan_id)=(p.org,p.id)
 WHERE s.org=${org} AND s.status='active'`;
  const series = await sql<
    { day: string; revenue: number; approved: number; declined: number; pending: number }[]
  >`WITH history AS (
 SELECT a.created_at::date AS day,sum(i.cents) FILTER(WHERE a.outcome='approved') AS revenue,
 count(*) FILTER(WHERE a.outcome='declined') AS declined,
 count(*) FILTER(WHERE a.outcome='approved') AS approved,
 count(*) FILTER(WHERE a.outcome='pending') AS pending
 FROM payments a JOIN invoices i ON (a.org,a.invoice_id)=(i.org,i.id)
 WHERE a.org=${org} AND a.created_at::date>=current_date-(${days}::int-1) GROUP BY 1)
 SELECT d::date::text AS day, coalesce(revenue,0)::float8 AS revenue,
 coalesce(approved,0)::int AS approved, coalesce(declined,0)::int AS declined,coalesce(pending,0)::int AS pending
 FROM generate_series(current_date-(${days}::int-1),current_date,'1 day') AS d LEFT JOIN history ON day=d::date ORDER BY d`;
  const approved = series.reduce((s, a) => s + a.approved, 0),
    declined = series.reduce((s, a) => s + a.declined, 0);
  return {
    ...metrics,
    series,
    approved,
    declined,
    pending: series.reduce((s, a) => s + a.pending, 0),
    failure: declined / Math.max(1, approved + declined),
  };
}
