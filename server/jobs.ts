import { audit, type DB, type Tx } from "./db";
import { delaySeconds, type Principal, Problem } from "./domain";
import { pay } from "./billing";

type Job = {
  org: string;
  id: string;
  invoice_id: string;
  status: string;
  attempts: number;
  simulate_fault: boolean;
  run_at: Date;
};
async function requireOpen(tx: Tx, org: string, id: string) {
  const [i] = await tx`SELECT status FROM invoices WHERE org=${org} AND id=${id} FOR UPDATE`;
  if (!i) throw new Problem(404, "not_found");
  if (i.status !== "open") throw new Problem(409, "already_paid");
}
export async function enqueue(tx: Tx, who: Principal, id: string, fault: boolean) {
  await requireOpen(tx, who.org, id);
  const [job] =
    await tx`INSERT INTO jobs(org,invoice_id,simulate_fault) VALUES (${who.org},${id},${fault}) RETURNING *`;
  await audit(tx, who, "job.queued", job.id);
  return job;
}
export async function replay(tx: Tx, who: Principal, id: string) {
  const [job] = await tx<Job[]>`SELECT * FROM jobs WHERE org=${who.org} AND id=${id} FOR UPDATE`;
  if (!job) throw new Problem(404, "not_found");
  if (job.status !== "failed") throw new Problem(409, "not_failed");
  await requireOpen(tx, who.org, job.invoice_id);
  const [row] =
    await tx`UPDATE jobs SET status='queued', attempts=0, simulate_fault=false,run_at=now() WHERE org=${who.org} AND id=${id} RETURNING *`;
  await audit(tx, who, "job.replayed", id);
  return row;
}
// Keep the lock through settlement. All effects are local SQL, no network calls.
export async function runOne(db: DB) {
  return db.begin(async (tx) => {
    const [j] = await tx<
      Job[]
    >`SELECT * FROM jobs WHERE status='queued' AND run_at<=now() ORDER BY run_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`;
    if (!j) return null;
    const who = { org: j.org, id: null };
    const attempt = j.attempts + 1;
    let state = "done";
    try {
      await tx.savepoint(async (sp) => {
        await requireOpen(sp, j.org, j.invoice_id);
        if (j.simulate_fault) throw Error("simulated_outage");
        await pay(
          sp,
          who,
          { invoice_id: j.invoice_id, outcome: "approved", request_id: j.id },
          "worker",
        );
      });
    } catch (e) {
      state =
        e instanceof Problem && e.code === "already_paid"
          ? "skipped"
          : attempt >= 3
            ? "failed"
            : "queued";
    }
    const [row] = await tx<Job[]>`UPDATE jobs SET attempts=${attempt},status=${state},
 run_at=CASE WHEN ${state}::text='queued' THEN now()+${delaySeconds(attempt)} * interval '1 second' ELSE now() END
 WHERE org=${j.org} AND id=${j.id} RETURNING *`;
    await audit(tx, who, "job." + (state === "queued" ? "retry" : state) + "." + attempt, j.id);
    return row;
  });
}
