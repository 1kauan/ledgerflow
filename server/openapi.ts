import { z } from "zod";
import { input } from "./domain";
import { resources } from "./queries";

const string = { type: "string" },
  integer = { type: "integer" },
  bool = { type: "boolean" };
const uuid = { type: "string", format: "uuid" },
  time = { type: "string", format: "date-time" };
const object = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
});
const base = { id: uuid, org: uuid, created_at: time };
const entities: Record<string, Record<string, unknown>> = {
  customers: { ...base, name: string, email: string },
  plans: { ...base, name: string, cents: integer, cadence: string },
  subscriptions: { ...base, plan_id: uuid, customer_id: uuid, status: string },
  invoices: {
    ...base,
    subscription_id: uuid,
    period: time,
    cents: integer,
    number: string,
    status: string,
  },
  payments: { ...base, invoice_id: uuid, request_id: uuid, outcome: string, source: string },
  jobs: {
    ...base,
    invoice_id: uuid,
    simulate_fault: bool,
    run_at: time,
    status: string,
    attempts: integer,
  },
  events: { ...base, kind: string, entity_id: uuid, actor: { type: ["string", "null"] } },
};
const joins: Record<string, Record<string, unknown>> = {
  subscriptions: { plan: string, customer: string, cents: integer, cadence: string },
  invoices: { customer: string, plan: string },
  payments: { number: string, cents: integer },
  jobs: { number: string },
};
function result(path: string, method: string) {
  if (path === "/login" || path === "/logout") return object({ ok: bool });
  if (path === "/me")
    return object({ id: uuid, org: uuid, organization: string, role: string, email: string });
  const counts = { approved: integer, pending: integer, declined: integer };
  if (path === "/dashboard")
    return object({
      ...counts,
      mrr: integer,
      active: integer,
      balance: integer,
      outstanding: integer,
      failure: { type: "number" },
      series: {
        type: "array",
        items: object({ ...counts, day: { type: "string", format: "date" }, revenue: integer }),
      },
    });
  const name = path === "/webhooks" ? "payments" : path.split("/")[1];
  if (method === "get")
    return object({
      items: { type: "array", items: object({ ...entities[name], ...joins[name] }) },
      page: integer,
      has_more: bool,
    });
  return object({ ...entities[name], ...(name === "payments" ? { duplicate: bool } : {}) });
}

const paths: Record<string, Record<string, unknown>> = {};
function route(
  path: string,
  method: "get" | "post",
  summary: string,
  schema?: z.ZodType,
  access = "admin",
  params: unknown[] = [],
) {
  const responses: Record<string, unknown> = {
    "200": {
      description: "JSON result",
      content: { "application/json": { schema: result(path, method) } },
    },
  };
  for (const code of [400, 401, 403, 404, 409, 413, 429, 500])
    responses[code] = {
      description: "Request failed",
      content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
    };
  paths[path] ??= {};
  paths[path][method] = {
    summary,
    description: access === "admin" ? "Requires admin session." : "",
    responses,
    parameters: params,
    security: access === "public" ? [] : [{ session: [] }],
    ...(schema
      ? {
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: z.toJSONSchema(schema, { target: "draft-2020-12", io: "input" }),
              },
            },
          },
        }
      : {}),
  };
}
const id = { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } };
route("/login", "post", "Start an eight-hour demo session", input.login, "public");
route("/logout", "post", "Revoke the current session", z.strictObject({}), "member");
route("/me", "get", "Current account and organization", undefined, "member");
route(
  "/dashboard",
  "get",
  "Current MRR and open invoices, UTC payment series",
  undefined,
  "member",
  [{ name: "days", in: "query", schema: { type: "integer", enum: [7, 30, 90], default: 30 } }],
);
for (const r of resources) {
  route("/" + r, "get", "List " + r + " • { items, page, has_more }", undefined, "member", [
    {
      name: "page",
      in: "query",
      schema: { type: "integer", minimum: 1, maximum: 10000, default: 1 },
    },
    {
      name: "limit",
      in: "query",
      schema: { type: "integer", minimum: 1, maximum: 100, default: 10 },
    },
    { name: "q", in: "query", schema: { type: "string", maxLength: 80 } },
  ]);
  if (r !== "events")
    route(
      "/" + r,
      "post",
      {
        customers: "Add customer",
        plans: "Add BRL plan in cents",
        subscriptions: "Start subscription",
        invoices: "Issue current period",
        payments: "Simulate payment • reuse request_id on retry",
        jobs: "Queue simulated settlement",
      }[r],
      input[r],
    );
}
route(
  "/subscriptions/{id}/transition",
  "post",
  "Pause, resume or cancel",
  input.transition,
  "admin",
  [id],
);
route("/jobs/{id}/replay", "post", "Retry failed job after outage", z.strictObject({}), "admin", [
  id,
]);
route(
  "/webhooks",
  "post",
  "HMAC-SHA256 hex of timestamp + '.' + raw body (300s window)",
  input.webhook,
  "public",
  ["X-Timestamp", "X-Signature"].map((name) => ({
    name,
    in: "header",
    required: true,
    schema: { type: "string" },
  })),
);
export const spec = {
  openapi: "3.1.0",
  info: {
    title: "LedgerFlow",
    version: "1.0.0",
    description:
      "Fictional BRL sandbox. Login with admin@nebula.test / ledger-demo. Browser cookies are automatic.",
  },
  servers: [{ url: "/api" }],
  paths,
  components: {
    securitySchemes: { session: { type: "apiKey", in: "cookie", name: "lf_session" } },
    schemas: {
      Error: { type: "object", required: ["error"], properties: { error: { type: "string" } } },
    },
  },
};
