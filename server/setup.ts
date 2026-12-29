import { connect, migrate, type DB } from "./db";

export async function seed(db: DB) {
  const hash = await Bun.password.hash("ledger-demo", {
    algorithm: "argon2id",
    memoryCost: 19456,
    timeCost: 2,
  });
  await db.begin(async (tx) => {
    const [org] =
      await tx`INSERT INTO organizations(name) VALUES ('Nébula Labs') ON CONFLICT DO NOTHING RETURNING id`;
    if (!org) return;
    const [other] = await tx`INSERT INTO organizations(name) VALUES ('Órbita Dev') RETURNING id`;
    await tx`INSERT INTO accounts(org,email,password_hash,role) VALUES
 (${org.id},'admin@nebula.test',${hash},'admin'),(${org.id},'viewer@nebula.test',${hash},'viewer'),(${other.id},'admin@orbita.test',${hash},'admin')`;
    const plans = await tx`INSERT INTO plans(org,name,cents,cadence) VALUES
 (${org.id},'Essencial',9900,'monthly'),(${org.id},'Escala',34900,'monthly'),
 (${org.id},'Studio',19900,'monthly'),(${org.id},'Enterprise',958800,'annual') RETURNING *`;
    const names = [
      "Lumina",
      "Vértice",
      "Nexo",
      "Atlas",
      "Senda",
      "Pulso",
      "Orbit",
      "Arco",
      "Solara",
      "Brisa",
      "Blend",
      "Cobalto",
      "Ponto",
      "Íris",
      "Vela",
      "Tinta",
    ];
    const suffix = ["Studio", "Cloud", "Digital", "Tech", "Lab"];
    for (let k = 0; k < 64; k++) {
      const plan = plans[k % 4];
      const [customer] =
        await tx`INSERT INTO customers(org,name,email,created_at) VALUES(${org.id},${names[k % 16] + " " + suffix[Math.floor(k / 16)]},${"demo" + k + "@example.test"},now()-interval '135 days') RETURNING id`;
      const [sub] =
        await tx`INSERT INTO subscriptions(org,customer_id,plan_id,status,created_at) VALUES(${org.id},${customer.id},${plan.id},${k < 58 ? "active" : k < 62 ? "paused" : "canceled"},now()-interval '130 days') RETURNING id`;
      for (let n = plan.cadence === "monthly" ? 3 : 0; n >= 0; n--) {
        const age = n === 0 ? k % Math.min(27, new Date().getUTCDate()) : k % 25;
        const [inv] = await tx`INSERT INTO invoices(org,subscription_id,period,cents,created_at)
 SELECT ${org.id},${sub.id},date_trunc(${plan.cadence === "monthly" ? "month" : "year"}::text,d)::date,${plan.cents},d
 FROM (SELECT CASE WHEN ${n}::int=0 THEN greatest(date_trunc('month',now()),now()-${age}*interval '1 day'-${k}*interval '1 second')
 ELSE date_trunc('month',now())-${n}*interval '1 month'+${age}*interval '1 day' END AS d) t RETURNING *`;
        const open = n === 0 && (k % 5 === 0 || k % 11 === 0);
        const outcomes: string[] = [];
        if ((k + n) % 7 === 0) outcomes.push("declined");
        if (!open) outcomes.push("approved");
        else if (k % 2 === 0) outcomes.push("pending");
        for (const outcome of outcomes) {
          await tx`INSERT INTO payments(org,invoice_id,outcome,source,request_id,created_at)
 VALUES(${org.id},${inv.id},${outcome},'dashboard',gen_random_uuid(),${inv.created_at})`;
          await tx`INSERT INTO events(org,entity_id,kind,created_at) VALUES (${org.id},${inv.id},${"dashboard." + outcome},${inv.created_at})`;
        }
        if (!open) await tx`UPDATE invoices SET status='paid' WHERE id=${inv.id}`;
      }
    }
  });
}
if (import.meta.main) {
  const db = connect();
  try {
    await migrate(db);
    if (Bun.argv.includes("--seed")) await seed(db);
    console.log("Database ready");
  } finally {
    await db.end();
  }
}
