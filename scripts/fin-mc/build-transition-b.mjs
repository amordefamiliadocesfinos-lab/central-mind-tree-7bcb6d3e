// Assemble the candidate deterministically for review and disposable tests.
// This does not install a migration, reserve a Drizzle number, or connect to Core.
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {resolve} from "node:path";
const files=[
 "CONTEXT_FOUNDATION","IMPORT_SCOPE","COMMERCIAL_RELATIONS","PRIVATE_RELATIONS_SCOPE",
 "BUSINESS_RPC_SCOPE","BANK_INTERNAL_SCOPE","CARD_INTERNAL_SCOPE","OBSERVATION_CRM_SCOPE",
 "COMMERCIAL_INTERNAL_SCOPE","CORPORATE_REMAINING_SCOPE","UNIVERSAL_REMAINING_SCOPE",
 "FINAL_DIRECT_SCOPE","G3_AUTHORITY_SCOPE","BUSINESS_MEMBERSHIP_SCOPE",
 "MANUAL_OBLIGATION","IMPORT_NEW_FACTS","RECONCILIATION","OAUTH_CHANNEL",
].map(x=>"docs/architecture/proposals/FIN_MC_E01_"+x+"_NAO_APLICAR.sql");
const output=process.argv[2];
if(!output||resolve(output).includes("/drizzle/migrations/"))throw Error("Candidate output only; never write the official migration journal here.");
const sql=["-- FIN-MC B: CANDIDATE ONLY. Do not execute in production.",
 "-- Requires the applied A schema and a reviewed member/consumer cutover.",
 "SET LOCAL lock_timeout='3s';",
 "LOCK TABLE public.financial_accounts,public.financial_categories,public.financial_entries,public.financial_movements IN ACCESS EXCLUSIVE MODE;",
 ...files.map(p=>"\n-- SOURCE "+p+"\n"+readFileSync(p,"utf8").trim())].join("\n")+"\n";
writeFileSync(output,sql);
console.log(JSON.stringify({files:files.length,bytes:Buffer.byteLength(sql),sha256:createHash("sha256").update(sql).digest("hex"),output}));
