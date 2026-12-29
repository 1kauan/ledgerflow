# Proposed free demo deployment

**Status** · Prepared locally. No repository has been pushed, account opened, service provisioned or payment authorized. Review the source and obtain explicit approval before publishing, signing up or incurring any charge.

Use one Render Free Docker web service for the static React bundle, API and in-process worker. Use Neon Free PostgreSQL for durable data. The Render filesystem is disposable. The code stores all operational state in PostgreSQL.

## Procedure after approval

1. Check the current [Render free limits](https://render.com/docs/free), [Docker hosting](https://render.com/hosting/docker), [Neon pricing](https://neon.com/pricing) and account eligibility. Stop if any step requires a paid plan or billing commitment.
2. Create a private Git repository first. Commit only source files and demo screenshots. Confirm that `.env`, cookies and dependencies are absent. Run the CI workflow, including the Linux container smoke test, before deployment. Obtain separate publication approval for public visibility.
3. Create an isolated Neon Free project, preferably PostgreSQL 17, near the web service. Use a dedicated database and the direct host for the session settings and transaction-scoped migration lock. Supply the private connection URI with `sslmode=verify-full`. Do not commit the URI.
4. Connect the approved repository to Render as a [Blueprint](https://render.com/docs/blueprint-spec). Review `render.yaml`. It selects Free, disables automatic deploys, requests `DATABASE_URL` privately, generates `WEBHOOK_SECRET` and enables secure cookies. Confirm the service binds to [0.0.0.0 and PORT](https://render.com/docs/web-services). Use HTTPS only.
5. Confirm `/health`, load `/docs` and exercise the admin and viewer flows with synthetic data. Check the logs for request metadata only. Demo logins are deliberately public. Treat all seeded data as disposable and shared. Do not use this deployment for actual clients.
6. Watch usage, including database hours, bandwidth, pipeline minutes and storage. Suspend the demo before limits are reached. To roll back code, redeploy the previous known good image only if compatible with current migrations. Keep existing backups and use forward corrective migrations. Removing a service does not delete a separate Neon database.

## Availability trade-offs

Render Free web services sleep after 15 minutes without inbound traffic. A cold start may take about a minute. Jobs wait while the service sleeps, then run when due. The scheduler only fills the current period. It cannot guarantee execution at midnight or exactly timed retries. A separate always-on worker would require a new hosting decision.

The reviewed free tiers list 750 Render instance hours per workspace per month and 100 Neon CU-hours per project per month, 1 GB per project and 5 GB monthly transfer. Check live limits before launch. [Neon scale-to-zero](https://neon.com/docs/introduction/scale-to-zero) depends on database inactivity. Polling while the app is awake keeps the database active. Free Render Postgres has an expiration window of 30 days, hence the separate database proposal.

The [Bun Docker guide](https://bun.com/guides/ecosystem/docker) and [setup-bun action](https://github.com/oven-sh/setup-bun) document the build approach. Container image pulls, remote CI, hosted TLS and provider quotas must still be verified in the target environment.
