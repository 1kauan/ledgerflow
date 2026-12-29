# LedgerFlow

[Português (Brasil)](README.md) | **English**

[![LedgerFlow CI](https://github.com/1kauan/ledgerflow/actions/workflows/ci.yml/badge.svg)](https://github.com/1kauan/ledgerflow/actions/workflows/ci.yml)

A multi-tenant recurring billing sandbox built with **Bun, Hono, TypeScript, PostgreSQL, React and Vite**. Issue invoices, simulate payment attempts, inspect the audit trail and recover a failed job from the dashboard. All amounts are fictional BRL. There is no payment gateway, card collection or money movement.

**Resumo em português** · Projeto de portfólio para estudar back-end SaaS. A aplicação separa organizações, impede a emissão duplicada, valida webhooks assinados e mantém uma fila de cobranças no PostgreSQL. A interface está em português. Use apenas dados fictícios.

[Guia de estudo e entrevista](docs/ESTUDO.md) · [HTTP API](docs/API.md) · [Deployment plan](docs/DEPLOY.md) · [Validation notes](docs/VALIDATION.md)

![LedgerFlow overview with payment history and invoices from the running demo](docs/overview.jpg)

<details>
<summary>Subscription controls and mobile layout</summary>

![Subscription list with billing and lifecycle actions](docs/subscriptions.jpg)

<img src="docs/mobile.jpg" alt="Mobile dashboard with invoices displayed as cards" width="330">
</details>

## Run with Docker Compose

From the repository root, use Docker with Compose v2 and a free local port on 3000 and 55432. The first build needs access to Docker Hub and npm.

```sh
cp .env.example .env
docker compose up --build --wait
```

In PowerShell use `Copy-Item .env.example .env` for the first line. Open the [dashboard](http://127.0.0.1:3000), [Swagger UI](http://127.0.0.1:3000/docs) or [OpenAPI JSON](http://127.0.0.1:3000/openapi.json). The server migrates on startup and loads fixtures when `DEMO_SEED=true`. Repeating the seed preserves the existing demo.

```sh
docker compose logs -f app
docker compose --profile test run --rm --build checks
docker compose down
```

The database lives in a named volume and survives shutdown. Compose sets the internal DB address and container port. The host-facing ports are bound to loopback. The sample password and signing key are intentionally public local fixtures.

## Windows without Docker

With Bun 1.5.0 and PostgreSQL 17 tools on PATH, use PowerShell from this folder as an ordinary user.

```powershell
.\scripts\demo.ps1 -Check
.\scripts\demo.ps1
```

If the executables are outside PATH, pass `-BunExe` with the path to `bun.exe` and `-PgBin` with the directory containing `postgres.exe`, `pg_ctl.exe` and `initdb.exe`. Keep the PostgreSQL distribution's sibling `lib` and `share` directories. This script uses a separate local cluster under `.local/pg` on loopback port 55433. It sets session-only demo environment variables, installs packages when missing and builds the client. It starts no Windows service. The first database initialization can take a minute. Open [the Windows demo](http://127.0.0.1:3010) or [its Swagger page](http://127.0.0.1:3010/docs). Stop with Ctrl+C in that terminal. Avoid running two instances. The script uses public demo values and is for a trusted local computer only.

If the shell terminates unexpectedly and that cluster is still running, use the matching `pg_ctl.exe -D .local/pg -m fast -w stop` from the project root. The Windows script overrides the normal port and webhook key while running. Use the standard configuration for the separate webhook CLI example.

## Try the product

All three accounts use `ledger-demo`. The UI preselects a demo login.

| Email | Organization | Access |
| --- | --- | --- |
| admin@nebula.test | Nébula Labs | Write, populated fixtures |
| viewer@nebula.test | Nébula Labs | Read-only |
| admin@orbita.test | Órbita Dev | Write, starts empty |

1. Explore the populated dashboard, change the chart range, and inspect **Eventos**.
2. Sign out, choose Órbita Dev and add a fictional customer and a monthly plan for `149,90`. Use `example.test` addresses.
3. Create a subscription, then choose **Faturar**. Repeat the action to see duplicate prevention.
4. In **Faturas**, simulate a declined payment. The invoice stays open. Simulate **Fila · Simular indisponibilidade** on the same invoice.
5. Watch **Fila de tarefas** auto-refresh. After three failures, choose **Reprocessar**. This clears the simulated outage and queues a new attempt. Check **Pagamentos** and **Visão geral** for one decline, one approval and R$ 149,90 collected.
6. Pause, resume and cancel the subscription. Compare the resulting MRR with cash collected.

## Local development

Use [Bun 1.5.0](https://bun.com/docs/installation) and PostgreSQL 17. The locked frontend build targets Windows x64, macOS x64/arm64 and glibc Linux x64/arm64. The default DB URL assumes the Compose database. Alternatively, supply an existing empty PostgreSQL database in `.env` with permission to create objects and test schemas.

```sh
cp .env.example .env
docker compose up -d --wait db
bun install --frozen-lockfile --ignore-scripts
bun run migrate
bun run seed
bun run verify
bun run start
```

Skip the Docker line with your own PostgreSQL. For hot reload, run `bun run dev` and `bun run web` in separate terminals instead of `bun run start`. Use the Vite URL printed in the terminal. The development proxy expects the API on port 3000. The production server serves `dist/` and the API on one origin.

| Command | Purpose |
| --- | --- |
| `bun run unit` | Domain tests, no database needed |
| `bun run integration` | Isolated PostgreSQL schema, HTTP and concurrency tests |
| `bun run lint` / `bun run typecheck` | Bun linter with zero warnings allowed and strict TypeScript checker |
| `bun run build` | Vite production client |
| `bun run verify` | Lint, typecheck, all tests and build |

Integration tests create a random `lf_test_*` schema and drop that schema on teardown. Use a disposable database. The CI workflow also builds and probes the Compose stack.

## Architecture

```mermaid
flowchart TD
    UI[React dashboard] --> HTTP[Hono routes]
    Hook[Signed simulator] --> HTTP
    HTTP --> Guard[Session or HMAC and Zod]
    Guard --> Billing[Billing services]
    Guard --> Read[Reporting queries]
    Worker[Scheduled loop] --> Renewal[Calendar renewal]
    Worker --> Queue[Claim due job]
    Queue --> Billing
    Renewal --> Billing
    Billing --> Tx[Transaction and audit]
    Tx --> PG[(PostgreSQL)]
    Read --> PG
    Queue --> PG
```

One deployable process owns HTTP and a non-overlapping worker loop. This keeps local payment effects and their audit entries in the same transaction. A separate queue service would add a second failure boundary. Postgres.js exposes parameterized SQL and explicit row locking. Vite bundles a client-only React application. No external chart service or runtime CDN is required.

| Area | Entry points |
| --- | --- |
| HTTP, session checks, errors, API schema | `server/app.ts`, `server/openapi.ts` |
| Validation, state machine, signatures | `server/domain.ts` |
| Invoice lifecycle, settlements, renewals | `server/billing.ts` |
| Job claiming and recovery | `server/jobs.ts`, `server/main.ts` |
| Migration runner, fixtures and reports | `server/db.ts`, `server/setup.ts`, `server/queries.ts` |
| Database invariants | `migrations/001_ledger.sql` |
| Dashboard and operations | `web/main.tsx`, `web/Overview.tsx`, `web/Table.tsx`, `web/Form.tsx` |

## Decisions and invariants

- Tenant scope comes from a server-side session. Composite foreign keys prevent cross-organization associations. Admin checks run at the API boundary. The worker is a trusted cross-tenant component.
- Subscription states are active, paused and canceled. Active can pause or cancel. Paused can resume or cancel. Cancellation is terminal. Pausing or canceling preserves issued debt and existing settlement jobs.
- A plan is an immutable price in integer cents from 1 to 100,000,000. Each invoice copies that price. Periods start on the first of the UTC month or January 1. The initial period is billed manually. Subsequent active periods are issued automatically, even if the initial one was skipped. No proration or historical catch-up.
- An invoice is unique by organization, subscription and period. Row locks coordinate lifecycle changes. A partial unique index permits at most one approved attempt per invoice. Declined and pending attempts remain as history. A later outcome is a new attempt with a new UUID.
- A job locks one row with `FOR UPDATE SKIP LOCKED`. The simulator runs in a savepoint. Failure rolls back local effects while the outer transaction records the attempt. Backoff is 5 then 10 seconds plus polling latency. The third error is terminal until an admin replays. A paid invoice causes a skip. A crash before commit releases the lock and rolls back effects.
- The worker scans up to 25 due renewals and 10 payment jobs per tick. Set `WORKER_MS=0` to disable it. Use at least 500 ms to enable it. Jobs have durable state, while timers live in the application process.
- MRR sums active monthly prices plus annual prices divided by 12, rounding the total once in PostgreSQL. Outstanding count and balance are current snapshots. The chart sums approved invoice values by UTC payment date. The failure rate divides declines by approvals plus declines in the selected range. With no final responses the UI shows zero. The donut counts all attempts, including pending ones.

## HTTP example

With the server running, use a POSIX shell or the local Swagger page. The two successful responses below are exact examples.

```sh
curl -sS -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"email":"admin@orbita.test","password":"ledger-demo"}' http://127.0.0.1:3000/api/login
# {"ok":true}
curl -sS -b cookies.txt 'http://127.0.0.1:3000/api/invoices?page=1&limit=10'
# {"items":[],"page":1,"has_more":false}  (fresh Órbita Dev)
```

See [API examples](docs/API.md) for writes, error codes and a signed webhook. Discard the local cookie file after testing. Keep secrets out of Git.

## Security and scope

Demo credentials are shared. Visitors using the same organization share its records. Use fictional data exclusively. Passwords are hashed with Argon2id, random session tokens are stored as digests and cookies expire after eight hours. The API accepts JSON writes, rejects cross-site browser writes and imposes a 16 KiB body limit. Logs contain method, status and duration, with no request bodies, cookies or query strings. The simple login throttle is process-wide. It is unsuitable for independent per-user production limits.

The simulation uses a single trusted webhook signer and an application-managed event history. There is no legal invoice issuance, accounting ledger, real payment processing, immutable external audit store, email delivery or subscription credit calculation. A real provider would require a durable outbox, provider idempotency, reconciliation, stronger access controls and independent operational monitoring.

## Development disclosure

This educational portfolio project was generated and tested with substantial AI assistance, including architecture, implementation, tests and documentation. It is designed for hands-on review. Reproduce the tests, trace one transaction and make a change you understand before presenting it in an interview.

