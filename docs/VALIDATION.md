# Local validation record

The following checks were run on Windows x64 with Bun 1.5.0, Vite 8.4.6 and a native PostgreSQL 17.12 server bound to loopback. The source pins React 19.3.1 and Hono 5.0.6. The demo data is synthetic and relative to UTC at seed time. Screenshot dates, row order and values can vary.

| Check | Observed outcome |
| --- | --- |
| `bun run lint` | Passed with zero problems |
| `bun run typecheck` | Passed with strict TypeScript settings |
| `bun test` | 17 passed, 0 failed, 112 expectations. Four unit and thirteen integration tests |
| `bun run build` | Production assets generated. Two module directive warnings from Lucide React about `use client` in this client-only build |
| `scripts/demo.ps1 -Check` | Portable PostgreSQL started, checks passed, server stopped |
| Local HTTP | Health probe, login, session, logout, signed payment and duplicate delivery worked. Second webhook returned the same payment UUID with `duplicate: true` |
| Browser | Dashboard, mobile layout at 390 CSS pixels, logout, second tenant, customer and plan forms, subscription, first invoice, decline, queued outage, three attempts, manual replay, settlement and updated metrics. Swagger UI loaded its local schema |
| Configuration | YAML parsing and frozen-install dry run for Linux glibc x64, including both native frontend bindings |

The integration suite covers foreign-tenant reads and writes, the viewer role, exact request keys, conflicting replay, a race with eight invoice issuers, competing approvals and workers, invalid signatures, suspension and cancellation, renewal, job exhaustion, rollback, cookie flags, body size, history and MRR. It uses a disposable schema with actual constraints. Retry tests advance the due time in that schema. The interactive browser walkthrough also waited for the real scheduler.

The terminal's network policy prevented direct npm downloads. Official package archives were obtained through the browser, then installed by Bun from a temporary local cache. The portable Bun archive and PostgreSQL distribution were checked against the published digests. The shipped lockfile uses standard npm resolution and platform-specific integrity entries. A clean online install on another computer remains to be verified.

No Docker engine was available here. The container build, Compose execution, hosted GitHub Actions, remote deployment and a long-running billing cycle across a real calendar boundary were not observed. The CI and deployment files are supplied for those environments. The browser walkthrough was manual automation during development and is not part of `bun test`. No coverage or performance claims are made.
