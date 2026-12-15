// Inventory, not a complete proof: finds direct literal table calls in application and Edge sources.
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import ts from "typescript";
const files=execFileSync("git",["ls-files","src","supabase/functions"],{encoding:"utf8"}).split("\n").filter(p=>/\.(tsx?|mjs|js)$/.test(p)&&!/\.(test|spec)\./.test(p)&&p!=="supabase/functions/mcp/index.ts");
const tables=new Set(["financial_entries","financial_movements","financial_accounts","financial_categories"]);
const rows=[];
for(const path of files){
 const source=readFileSync(path,"utf8"),sf=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true);
 function visit(n){
  if(ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)&&n.expression.name.text==="from"&&n.arguments.length&&ts.isStringLiteral(n.arguments[0])&&tables.has(n.arguments[0].text)){
   let top=n;while(top.parent&&(ts.isPropertyAccessExpression(top.parent)||ts.isCallExpression(top.parent))){const parent=top.parent;if(ts.isPropertyAccessExpression(parent)&&parent.expression!==top)break;if(ts.isCallExpression(parent)&&parent.expression!==top){if(ts.isIdentifier(parent.expression)&&["scopeBusinessQuery","applySignal"].includes(parent.expression.text)&&parent.arguments[0]===top){top=parent;continue;}break;}top=parent;}
   const chain=top.getText(sf),operation=chain.match(/\.(select|insert|update|delete|upsert)\s*\(/)?.[1]??"unknown";
   const scoped=/scopeBusinessQuery\s*\(|businessFinancialRow\s*\(|\.map\(businessFinancialRow\)|\.eq\(\s*['"]context_id['"]|context_id\s*:/.test(chain);
   rows.push({path,line:sf.getLineAndCharacterOfPosition(n.getStart(sf)).line+1,table:n.arguments[0].text,operation,status:scoped?"explicit_scope_candidate":"review_required"});
  }
  ts.forEachChild(n,visit);
 }
 visit(sf);
}
const report={filesScanned:files.length,directCalls:rows.length,scopeCandidates:rows.filter(r=>r.status==="explicit_scope_candidate").length,reviewRequired:rows.filter(r=>r.status==="review_required")};
console.log(JSON.stringify(report,null,2));
// Inventory only: dynamic queries, embedded relations, RPCs and service-role callers need independent review.
