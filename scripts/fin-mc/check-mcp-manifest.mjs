import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const manifest=JSON.parse(readFileSync(".lovable/mcp/manifest.json","utf8"));
const bundle=readFileSync("supabase/functions/mcp/index.ts","utf8");
const source=readFileSync("src/lib/mcp/tools/financial-context-tools.ts","utf8");
const wanted=["financial_context_references","financial_context_account_state","financial_context_import_new","financial_context_reconcile_bank"];
assert.equal(manifest.mcp.tools.length,10);
assert.equal(new Set(manifest.mcp.tools.map(t=>t.name)).size,10);
for(const t of manifest.mcp.tools){
 assert.ok(bundle.includes('name: "'+t.name+'"'),"Tool absent in generated bundle: "+t.name);
 if(wanted.includes(t.name)){
  assert.ok(source.includes('name:"'+t.name+'"') || source.includes('name: "'+t.name+'"'),"Tool absent in source: "+t.name);
  assert.equal(t.annotations.readOnlyHint,!["financial_context_import_new","financial_context_reconcile_bank"].includes(t.name));
  assert.equal(t.inputSchema.additionalProperties,false);
  assert.ok(!Object.hasOwn(t.inputSchema.properties,"actor_id")&&!Object.hasOwn(t.inputSchema.properties,"agent_id"));
 }
}
for(const n of wanted)assert.ok(manifest.mcp.tools.some(t=>t.name===n));
assert.equal(manifest.mcp.tools.find(t=>t.name==="financial_context_import_new").inputSchema.properties.rows.maxItems,300);
console.log("PASS candidate MCP registry, bundle and manifest consistency");
