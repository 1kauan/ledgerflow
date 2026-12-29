import { Hono, type Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { bodyLimit } from "hono/body-limit";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { input, Problem, uuid, verify } from "./domain";
import { change, issue, pay, register } from "./billing";
import { enqueue, replay } from "./jobs";
import { dashboard, list, resources } from "./queries";
import { spec } from "./openapi";
import type { DB } from "./db";

type Member = {
  id: string;
  org: string;
  role: "admin" | "viewer";
  email: string;
  organization: string;
};
type Env = { Variables: { user: Member } };
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const session = (c: Context) => digest(getCookie(c, "lf_session") ?? "");
const cookie = {
  path: "/",
  httpOnly: true,
  sameSite: "Strict" as const,
  secure: process.env.SECURE_COOKIE === "true",
};
const paging = z.strictObject({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  q: z.string().max(80).default(""),
});
function parse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new Problem(400, "invalid_json");
  }
}
async function body(c: Context) {
  return parse(await c.req.text());
}

export function createApp(db: DB, key: string, logging = true) {
  if (!key || key.length < 32 || (cookie.secure && key.startsWith("demo-local-only")))
    throw Error("Set WEBHOOK_SECRET (at least 32 characters)");
  const app = new Hono<Env>();
  let minute = 0,
    hits = 0;
  app.onError((err, c) => {
    if (err instanceof Problem) return c.json({ error: err.code }, err.status);
    if (err instanceof z.ZodError) return c.json({ error: "validation" }, 400);
    if ("code" in err && err.code === "23505") return c.json({ error: "conflict" }, 409);
    if ("code" in err && err.code === "23503") return c.json({ error: "not_found" }, 404);
    if (logging) console.error(JSON.stringify({ event: "unexpected_error", name: err.name }));
    return c.json({ error: "internal" }, 500);
  });
  app.notFound((c) => c.json({ error: "not_found" }, 404));
  app.use("*", async (c, next) => {
    const t = performance.now();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'",
    );
    if (c.req.path.startsWith("/api/")) c.header("Cache-Control", "no-store");
    await next();
    if (logging)
      console.log(
        JSON.stringify({
          method: c.req.method,
          status: c.res.status,
          ms: Math.round(performance.now() - t),
        }),
      );
  });
  app.get("/health", async (c) => {
    await db`SELECT 1`;
    return c.json({ ok: true });
  });
  app.get("/openapi.json", (c) => c.json(spec));
  app.get("/docs", (c) =>
    c.html(
      '<!doctype html><title>LedgerFlow API</title><link rel="stylesheet" href="/swagger-ui.css"><div id="swagger-ui"></div><script src="/swagger-ui-bundle.js"></script><script src="/docs.js"></script>',
    ),
  );
  app.get("/docs.js", (c) =>
    c.body('SwaggerUIBundle({url:"/openapi.json",dom_id:"#swagger-ui",validatorUrl:null})', 200, {
      "Content-Type": "application/javascript",
    }),
  );
  for (const file of ["swagger-ui.css", "swagger-ui-bundle.js"])
    app.get("/" + file, () => new Response(Bun.file("node_modules/swagger-ui-dist/" + file)));
  app.use(
    "/api/*",
    bodyLimit({ maxSize: 16384, onError: (c) => c.json({ error: "too_large" }, 413) }),
  );
  app.use("/api/*", async (c, next) => {
    if (
      c.req.method === "POST" &&
      (!/^application\/json(?:;|$)/i.test(c.req.header("Content-Type") ?? "") ||
        c.req.header("Sec-Fetch-Site") === "cross-site")
    )
      throw new Problem(400, "json_required");
    await next();
  });
  app.post("/api/login", async (c) => {
    const current = Math.floor(Date.now() / 60000);
    if (minute !== current) {
      minute = current;
      hits = 0;
    }
    if (++hits > 60) throw new Problem(429, "rate_limit");
    const info = input.login.parse(await body(c));
    const [a] = await db<
      { id: string; password_hash: string }[]
    >`SELECT id,password_hash FROM accounts WHERE email=${info.email}`;
    if (!a || !(await Bun.password.verify(info.password, a.password_hash)))
      throw new Problem(401, "invalid_login");
    const token = randomBytes(32).toString("hex");
    await db`DELETE FROM sessions WHERE expires_at<=now() OR digest=${session(c)}`;
    await db`INSERT INTO sessions(digest,account,expires_at) VALUES(${digest(token)},${a.id},now()+interval '8 hours')`;
    setCookie(c, "lf_session", token, { ...cookie, maxAge: 28800 });
    return c.json({ ok: true });
  });
  app.post("/api/webhooks", async (c) => {
    const bytes = await c.req.arrayBuffer();
    let raw: string;
    try {
      raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      throw new Problem(400, "invalid_json");
    }
    if (!verify(key, c.req.header("X-Timestamp") ?? "", c.req.header("X-Signature") ?? "", raw))
      throw new Problem(401, "bad_signature");
    const { org, ...p } = input.webhook.parse(parse(raw));
    return c.json(await db.begin((tx) => pay(tx, { org, id: null }, p, "webhook")));
  });
  app.use("/api/*", async (c, next) => {
    const [user] = await db<
      Member[]
    >`SELECT a.id,a.email,a.org,a.role,o.name AS organization FROM sessions s
 JOIN accounts a ON s.account=a.id JOIN organizations o ON a.org=o.id
 WHERE s.digest=${session(c)} AND s.expires_at>now()`;
    if (!user) throw new Problem(401, "unauthorized");
    if (c.req.method !== "GET" && c.req.path !== "/api/logout" && user.role !== "admin")
      throw new Problem(403, "forbidden");
    c.set("user", user);
    await next();
  });
  app.get("/api/me", (c) => c.json(c.var.user));
  app.post("/api/logout", async (c) => {
    await db`DELETE FROM sessions WHERE digest=${session(c)}`;
    deleteCookie(c, "lf_session", cookie);
    return c.json({ ok: true });
  });
  app.get("/api/dashboard", async (c) => {
    const days = z.enum(["7", "30", "90"]).parse(c.req.query("days") ?? "30");
    return c.json(await dashboard(db, c.var.user.org, Number(days)));
  });
  for (const r of resources)
    app.get("/api/" + r, async (c) => {
      const { page, limit, q } = paging.parse(c.req.query());
      return c.json(await list(db, c.var.user.org, r, page, limit, q));
    });
  for (const r of ["customers", "plans", "subscriptions"] as const)
    app.post("/api/" + r, async (c) => {
      const data = input[r].parse(await body(c));
      return c.json(await db.begin((tx) => register(tx, c.var.user, r, data)));
    });
  app.post("/api/subscriptions/:id/transition", async (c) => {
    const { action } = input.transition.parse(await body(c));
    return c.json(
      await db.begin((tx) => change(tx, c.var.user, uuid.parse(c.req.param("id")), action)),
    );
  });
  app.post("/api/invoices", async (c) => {
    const { subscription_id } = input.invoices.parse(await body(c));
    return c.json(await db.begin((tx) => issue(tx, c.var.user, subscription_id)));
  });
  app.post("/api/payments", async (c) => {
    const p = input.payments.parse(await body(c));
    return c.json(await db.begin((tx) => pay(tx, c.var.user, p, "dashboard")));
  });
  app.post("/api/jobs", async (c) => {
    const p = input.jobs.parse(await body(c));
    return c.json(await db.begin((tx) => enqueue(tx, c.var.user, p.invoice_id, p.simulate_fault)));
  });
  app.post("/api/jobs/:id/replay", async (c) =>
    c.json(await db.begin((tx) => replay(tx, c.var.user, uuid.parse(c.req.param("id"))))),
  );
  app.get("/", () => new Response(Bun.file("dist/index.html")));
  app.get("/assets/:file", async (c) => {
    const name = c.req.param("file");
    const file = Bun.file("dist/assets/" + name);
    return /^[\w.-]+\.(js|css|woff2)$/.test(name) && (await file.exists())
      ? new Response(file)
      : c.notFound();
  });
  return app;
}
