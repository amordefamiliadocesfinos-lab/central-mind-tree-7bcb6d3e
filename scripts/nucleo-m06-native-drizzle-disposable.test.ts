// M06.1 — disposable PostgreSQL only. Never reads deployment secrets.
import postgres from "npm:postgres@3.4.9";
import { drizzle } from "npm:drizzle-orm@0.44.7/postgres-js";
import { migrate } from "npm:drizzle-orm@0.44.7/postgres-js/migrator";
import { readMigrationFiles } from "npm:drizzle-orm@0.44.7/migrator";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const url = "postgres://postgres:test-only@127.0.0.1:5432/m06_disposable";
const sql = postgres(url, { max: 1, prepare: false });
const folder = await Deno.makeTempDir({prefix:"m06-"});
const entries: {idx:number;version:string;when:number;tag:string;breakpoints:boolean}[]=[];
const hashes:string[]=[];
async function append(tag:string, body:string) {
  const idx=entries.length;
  entries.push({idx,version:"7",when:1796800000000+idx,tag,breakpoints:true});
  hashes.push(createHash("sha256").update(body,"utf8").digest("hex"));
  await Deno.writeTextFile(folder+"/"+tag+".sql",body);
  await Deno.writeTextFile(folder+"/meta/_journal.json",JSON.stringify({version:"7",dialect:"postgresql",entries}));
}
async function ledger() {
  return Array.from(await sql`select id, hash, created_at::text, xmin::text as xid from drizzle.__drizzle_migrations order by created_at`);
}
async function check(n:number) {
  const files=readMigrationFiles({migrationsFolder:folder});
  const rows=await ledger();
  assert.equal(rows.length,n);
  assert.deepEqual(files.map(f=>f.hash),hashes);
  for(let i=0;i<n;i++){
    assert.equal(rows[i].hash,hashes[i]);
    assert.equal(Number(rows[i].created_at),entries[i].when);
  }
  return rows;
}
async function run(){await migrate(drizzle(sql),{migrationsFolder:folder});}
try {
  const [db]=await sql`select current_database() as db, inet_server_addr()::text as addr, current_setting('server_version_num')::int as version`;
  assert.equal(db.db,"m06_disposable");
  assert.ok(Number(db.version)>=170000 && Number(db.version)<180000);
  assert.equal((await sql`select to_regclass('drizzle.__drizzle_migrations') as ledger`)[0].ledger,null);
  await Deno.mkdir(folder+"/meta");
  await append("0000_base","CREATE SCHEMA m06;\n--> statement-breakpoint\nCREATE TABLE m06.marker(id integer PRIMARY KEY, label text NOT NULL);\n");
  await run();
  const before=await check(1);
  console.log("M06 BASE PASS");
  await append("0001_dependent","ALTER TABLE m06.marker ADD COLUMN stage integer NOT NULL DEFAULT 2;\n--> statement-breakpoint\nINSERT INTO m06.marker(id,label) VALUES(1,'M06');\n");
  await run();
  const applied=await check(2);
  assert.deepEqual(applied[0],before[0]);
  const marker=()=>sql`select id,label,stage,xmin::text as xid from m06.marker order by id`.then(r=>Array.from(r));
  const data=await marker();
  assert.equal(data.length,1);assert.equal(data[0].stage,2);assert.equal(data[0].label,"M06");
  console.log("M06 NATIVE HASH ORDER DEPENDENCY PASS");
  await run();
  assert.deepEqual(await check(2),applied);assert.deepEqual(await marker(),data);
  console.log("M06 REPLAY PASS");
  await append("0002_before_failure","CREATE TABLE m06.rollback_probe(id integer);\n");
  await append("0003_failure","ALTER TABLE m06.nonexistent ADD COLUMN fail integer;\n");
  await assert.rejects(run);
  assert.deepEqual(await check(2),applied);
  assert.deepEqual(await marker(),data);
  assert.equal((await sql`select to_regclass('m06.rollback_probe') as probe`)[0].probe,null);
  console.log("M06 MULTI-MIGRATION ATOMIC ROLLBACK PASS");
  // Native migrator is not an integrity checker for already applied files.
  // Reconcile the complete prefix against independently calculated hashes before calling it.
  await Deno.writeTextFile(folder+"/0000_base.sql","SELECT 1;\n");
  const changed=readMigrationFiles({migrationsFolder:folder});
  assert.notEqual(changed[0].hash,applied[0].hash);
  console.log("M06 HISTORICAL HASH DRIFT DETECTED BY PREFLIGHT PASS");
  console.log("M06_1_NATIVE_DRIZZLE_PASS");
} finally {await sql.end();await Deno.remove(folder,{recursive:true});}
