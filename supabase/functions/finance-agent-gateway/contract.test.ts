import SwaggerParser from "npm:@apidevtools/swagger-parser@12.0.0";
import { strict as assert } from "node:assert";
import { readMigrationFiles } from "npm:drizzle-orm@0.44.7/migrator";

Deno.test("OpenAPI 3.1 validates with resolvable schemas and all five actions", async () => {
  const spec = JSON.parse(await Deno.readTextFile(new URL("../../../openapi-finance-agent.json", import.meta.url)));
  await SwaggerParser.validate(spec);
  const op = spec.paths["/functions/v1/finance-agent-gateway"].post;
  assert.equal(spec.openapi, "3.1.0");
  assert.equal(op.operationId, "financeAgentGateway");
  assert.equal(op["x-openai-isConsequential"], true);
  assert.equal(spec.components.securitySchemes.bearerAuth.scheme, "bearer");
  // SwaggerParser resolves refs in place.
  assert.equal(op.requestBody.content["application/json"].schema.oneOf.length, 5);
});
Deno.test("Drizzle journal parses native SQL and snapshots link 0029 through 0031", async () => {
  const url = new URL("../../../drizzle/migrations/", import.meta.url);
  const folder = decodeURIComponent(url.pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  const files = readMigrationFiles({ migrationsFolder: folder });
  assert.equal(files.length, 32);
  assert.equal(files[29].hash, "9695e0b6b7769a8e2d2dabc8f65fe5af278c5ded2fdeec8a156a99fd37595a30");
  assert.equal(files[29].folderMillis, 1796475194428);
  assert.equal(files[30].folderMillis, 1796487600000);
  assert.equal(files[31].folderMillis, 1796487600001);
  assert.ok(files[31].sql.join("\n").includes("0029 ledger row changed"));
  assert.ok(files[30].sql.join("\n").includes("CREATE FUNCTION public.finance_agent_dispatch_v1"));
  assert.ok(files[30].folderMillis > files[29].folderMillis);
  const old = JSON.parse(await Deno.readTextFile(new URL("meta/0029_snapshot.json", url)));
  const next = JSON.parse(await Deno.readTextFile(new URL("meta/0030_snapshot.json", url)));
  assert.equal(next.prevId, old.id);
  assert.notEqual(next.id, old.id);
  const verification = JSON.parse(await Deno.readTextFile(new URL("meta/0031_snapshot.json", url)));
  assert.equal(verification.prevId, next.id);
  assert.notEqual(verification.id, next.id);
  assert.notEqual(verification.id, old.id);
});
