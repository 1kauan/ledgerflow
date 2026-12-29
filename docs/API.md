# HTTP API

Base URL for local use is `http://127.0.0.1:3000/api`. Open `/docs` for the interactive contract or `/openapi.json` for the machine-readable version. The OpenAPI request schemas come from the same Zod definitions as the handlers. Successful operations return HTTP 200. A JSON error has one stable `error` field.

## Session and tenant

`POST /login` takes an email and password and returns an HttpOnly, SameSite Strict session cookie. `GET /me` returns the current account, role and organization UUID. `POST /logout` with `{}` revokes the cookie. Use `Content-Type: application/json` on **every** POST, including empty operations. The viewer can read all organization lists and log out. Only admins can mutate records.

## Resources

All seven lists accept `page` (1–10000), `limit` (1–100, default 10) and `q` (up to 80 characters). Results are ordered by creation time descending then UUID. Search matches case-insensitive substrings across the scoped row, including identifiers and internal status names. Offset pagination and row serialization suit small demos. For large datasets use keyset pagination and targeted search indexes.

| Path | GET | POST body |
| --- | --- | --- |
| `/customers` | Customers | `{"name":"Pixel Demo","email":"pixel@example.test"}` |
| `/plans` | Plans | `{"name":"Equipe","cents":14990,"cadence":"monthly"}` |
| `/subscriptions` | Customer and plan details | `{"customer_id":"<uuid>","plan_id":"<uuid>"}` |
| `/subscriptions/{id}/transition` | — | `{"action":"pause"}`, `resume` or `cancel` |
| `/invoices` | Invoices with customer and plan | `{"subscription_id":"<uuid>"}` |
| `/payments` | Attempt history | `{"invoice_id":"<uuid>","request_id":"<new uuid>","outcome":"pending"}` |
| `/jobs` | Queue and attempts | `{"invoice_id":"<uuid>","simulate_fault":true}` |
| `/jobs/{id}/replay` | — | `{}` after three failures |
| `/events` | Audit feed | — |
| `/dashboard?days=30` | Metrics, totals and daily series for 7, 30 or 90 days | — |

Use `annual` for yearly pricing. Outcomes are `pending`, `declined` and `approved`. A job with `simulate_fault=false` attempts approval. An outage simulation never talks to a financial service.

## Example

After login with the cookie jar from the README, use a unique plan name.

```sh
curl -sS -b cookies.txt -H 'Content-Type: application/json' \
  -d '{"name":"Equipe","cents":14990,"cadence":"monthly"}' \
  http://127.0.0.1:3000/api/plans
```

Illustrative response with fictional IDs and timestamp

```json
{
  "id": "66752feb-2759-49db-981f-1b7cd10259ad",
  "org": "15fa398b-8a91-4cc2-b828-edb2cb694da4",
  "name": "Equipe",
  "cents": 14990,
  "cadence": "monthly",
  "created_at": "2026-12-20T12:00:00.000Z"
}
```

Repeating this request in the same organization returns `409 {"error":"conflict"}`. An amount of `0.5` returns `400 {"error":"validation"}`. Duplicate invoices return `409 {"error":"already_issued"}`. Reuse the same payment request UUID after a timeout. Matching retries return the original record and `duplicate: true`. Changing an outcome under an existing key is a conflict.

## Signed webhook

The server expects `POST /webhooks` with the same payment fields plus `org`. Use a fresh unpaid invoice UUID from `GET /invoices?q=open` and its organization UUID. The field `number` is a display label. The database key is `id`.

```sh
bun scripts/webhook.ts ORG_UUID INVOICE_UUID REQUEST_UUID
# Or run inside the local container
docker compose exec app bun scripts/webhook.ts ORG_UUID INVOICE_UUID REQUEST_UUID
```

Replace all three placeholders with UUIDs. Generate a request UUID using `bun -e 'console.log(crypto.randomUUID())'`. Running the command twice with the same IDs demonstrates replay protection. The script always targets the local API and simulates approval. Never put the signing secret into React or a URL.

- `X-Timestamp` is a ten-digit Unix timestamp in seconds, within 300 seconds of the server clock in either direction.
- `X-Signature` is the 64-character lowercase hex HMAC-SHA256 over the UTF-8 bytes of `timestamp + "." + rawBody`. Sign the exact serialization that will be sent.
- A valid signature authorizes a trusted simulator to act on the organization in the body. The server scopes the invoice lookup to it. The idempotency key is the combination of organization, source and request UUID. Its record is stored in the same transaction as payment and audit changes.
- Stale or invalid signatures return `401 bad_signature`. A new approval after settlement returns `409 already_paid`. Replaying a matching event succeeds even after settlement. Concurrent use of one request UUID on different invoices may hit the database uniqueness guard and return `409 conflict`.

## Other errors

| HTTP | Meaning |
| --- | --- |
| 400 | Invalid JSON, invalid schema, unsupported range or cross-site POST |
| 401 | Invalid login, missing/expired session or bad signature |
| 403 | Viewer attempted an admin operation |
| 404 | Missing or inaccessible record |
| 409 | Duplicate or incompatible state |
| 413 | JSON request too large |
| 429 | More than 60 login attempts during a process-local clock minute |
| 500 | Unexpected error with details withheld |

`GET /health` performs a lightweight database probe outside the API prefix. Use the Swagger login operation before trying protected routes in that same browser.
