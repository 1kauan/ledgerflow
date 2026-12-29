import postgres, { type TransactionSql } from "postgres";
import { readdir } from "node:fs/promises";
import type { Principal } from "./domain";

export type Tx = TransactionSql;
export function connect(schema = "public") {
  const url = process.env.DATABASE_URL;
  if (!url) throw Error("DATABASE_URL is required");
  return postgres(url, {
    connection: { timezone: "UTC", search_path: schema },
    onnotice: () => {},
    max: 10,
  });
}
export type DB = ReturnType<typeof connect>;
export async function migrate(db: DB) {
  await db.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(572190)`;
    await tx`CREATE TABLE IF NOT EXISTS schema_versions (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())`;
    for (const file of (await readdir("migrations")).filter((f) => f.endsWith(".sql")).sort()) {
      if ((await tx`SELECT 1 FROM schema_versions WHERE name=${file}`).length) continue;
      await tx.unsafe(await Bun.file("migrations/" + file).text()).simple();
      await tx`INSERT INTO schema_versions(name) VALUES (${file})`;
    }
  });
}
export async function audit(tx: Tx, who: Principal, kind: string, entity: string) {
  await tx`INSERT INTO events(org,actor,kind,entity_id) VALUES(${who.org},${who.id},${kind},${entity})`;
}
