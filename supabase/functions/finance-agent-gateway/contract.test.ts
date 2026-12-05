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
Deno.test("Drizzle journal parses native SQL and the new snapshot links to 0029", async () => {
  const url = new URL("../../../drizzle/migrations/", import.meta.url);
  const folder = decodeURIComponent(url.pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  const files = readMigrationFiles({ migrationsFolder: folder });
  assert.equal(files.length, 31);
  assert.ok(files[30].sql.join("\n").includes("CREATE FUNCTION public.finance_agent_dispatch_v1"));
  assert.ok(files[30].folderMillis > files[29].folderMillis);
  const old = JSON.parse(await Deno.readTextFile(new URL("meta/0029_snapshot.json", url)));
  const next = JSON.parse(await Deno.readTextFile(new URL("meta/0030_snapshot.json", url)));
  assert.equal(next.prevId, old.id);
  assert.notEqual(next.id, old.id);
});
