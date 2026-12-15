// Runs only pending 0030–0031 via the native Drizzle journal, with a verified 0029 predecessor.
import postgres from "npm:postgres@3.4.9";
import { drizzle } from "npm:drizzle-orm@0.44.7/postgres-js";
import { migrate } from "npm:drizzle-orm@0.44.7/postgres-js/migrator";
import { readMigrationFiles } from "npm:drizzle-orm@0.44.7/migrator";
const url = Deno.env.get("LOVABLE_DB_MIGRATION_URL");
if (!url) throw new Error("Set LOVABLE_DB_MIGRATION_URL through the deployment secret store");
const folder = new URL("../drizzle/migrations/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const files = readMigrationFiles({ migrationsFolder: decodeURIComponent(folder) });
if (files.length !== 32) throw new Error("Expected native journal ending exactly at 0031");
const previous = files[29], next = files[30], verification = files[31];
if (previous.hash !== "9695e0b6b7769a8e2d2dabc8f65fe5af278c5ded2fdeec8a156a99fd37595a30" ||
    previous.folderMillis !== 1796475194428 || next.folderMillis !== 1796487600000 ||
    verification.folderMillis !== 1796487600001) throw new Error("Unexpected native migration chain");
const sql = postgres(url, { max: 1, prepare: false, ssl: "require" });
try {
  // Advisory session lock also serializes two copies of this deployment tool.
  await sql`SELECT pg_advisory_lock(hashtextextended('finance-agent-native-deploy',0))`;
  const tail = await sql`SELECT hash,created_at FROM drizzle.__drizzle_migrations WHERE created_at >= ${previous.folderMillis} ORDER BY created_at ASC`;
  const expected = [previous, next, verification];
  if (tail.length < 1 || tail.length > expected.length ||
      tail.some((row, i) => row.hash !== expected[i].hash || Number(row.created_at) !== expected[i].folderMillis)) {
    throw new Error("Unexpected native ledger chain; no change made");
  }
  if (tail.length === expected.length) {
    console.log("0030 and 0031 already applied; no change");
  } else {
    await migrate(drizzle(sql), { migrationsFolder: decodeURIComponent(folder) });
    const applied = await sql`SELECT hash,created_at FROM drizzle.__drizzle_migrations WHERE created_at >= ${previous.folderMillis} ORDER BY created_at ASC`;
    if (applied.length !== expected.length || applied.some((row, i) => row.hash !== expected[i].hash || Number(row.created_at) !== expected[i].folderMillis)) {
      throw new Error("Native ledger readback mismatch");
    }
    console.log("0030 and 0031 verified through native Drizzle ledger");
  }
} finally {
  await sql`SELECT pg_advisory_unlock(hashtextextended('finance-agent-native-deploy',0))`.catch(() => {});
  await sql.end();
}
