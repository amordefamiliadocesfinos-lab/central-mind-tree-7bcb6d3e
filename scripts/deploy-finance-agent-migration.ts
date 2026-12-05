// Runs only 0030 via the native Drizzle journal, with a verified 0029 predecessor.
import postgres from "npm:postgres@3.4.9";
import { drizzle } from "npm:drizzle-orm@0.44.7/postgres-js";
import { migrate } from "npm:drizzle-orm@0.44.7/postgres-js/migrator";
import { readMigrationFiles } from "npm:drizzle-orm@0.44.7/migrator";
const url = Deno.env.get("LOVABLE_DB_MIGRATION_URL");
if (!url) throw new Error("Set LOVABLE_DB_MIGRATION_URL through the deployment secret store");
const folder = new URL("../drizzle/migrations/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const files = readMigrationFiles({ migrationsFolder: decodeURIComponent(folder) });
if (files.length !== 31) throw new Error("Expected native journal ending exactly at 0030");
const sql = postgres(url, { max: 1, prepare: false, ssl: "require" });
try {
  // Advisory session lock also serializes two copies of this deployment tool.
  await sql`SELECT pg_advisory_lock(hashtextextended('finance-agent-native-deploy',0))`;
  const last = await sql`SELECT hash,created_at FROM drizzle.__drizzle_migrations ORDER BY created_at DESC LIMIT 1`;
  if (last.length !== 1) throw new Error("Native Drizzle ledger missing; use the project's deployment pipeline");
  const previous = files[29], next = files[30];
  if (last[0].hash === next.hash && Number(last[0].created_at) === next.folderMillis) {
    console.log("0030 already applied; no change");
  } else {
    if (last[0].hash !== previous.hash || Number(last[0].created_at) !== previous.folderMillis) throw new Error("Expected verified 0029 as latest native migration; no change made");
    await migrate(drizzle(sql), { migrationsFolder: decodeURIComponent(folder) });
    console.log("0030 applied through native Drizzle ledger");
  }
} finally {
  await sql`SELECT pg_advisory_unlock(hashtextextended('finance-agent-native-deploy',0))`.catch(() => {});
  await sql.end();
}
