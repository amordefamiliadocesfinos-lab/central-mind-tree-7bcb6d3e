"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),ts=require("typescript"),vm=require("node:vm");
const source=fs.readFileSync("src/lib/nucleo/managerBoardV1.ts","utf8");
const box={exports:{}};
vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,box);
const {managerBoard,managerColumn,managerFrontCode}=box.exports;
const work=(id,code,kind,parent_id,status)=>Object.freeze({id,code,kind,parent_id,status});
const rows=Object.freeze([
 work("s","SHO","modulo",null,"planejado"),work("c","CRM","modulo",null,"em_andamento"),
 work("f12","SHO-F12","frente","s","em_andamento"),work("f12a","SHO-F12-1","subfrente","f12","em_validacao"),
 work("f12b","SHO-F12-2","subfrente","f12","bloqueado"),work("f12c","SHO-F12-3","subfrente","f12","concluido"),
 work("c2","CRM-UX02","frente","c","planejado"),work("f10","SHO-F12-10","subfrente","f12","planejado"),
 work("orphan","X-1","frente","missing","planejado"),work("cycle","X-2","subfrente","cycle","planejado"),
]);
const board=managerBoard(rows);
assert.deepEqual(Array.from(board.modules,x=>x.module.code),["CRM","SHO"]);
assert.deepEqual(Array.from(board.modules[1].fronts,x=>x.code),["SHO-F12","SHO-F12-1","SHO-F12-2","SHO-F12-3","SHO-F12-10"]);
assert.deepEqual(Array.from(board.unassigned,x=>x.code),["X-1","X-2"]);
assert.equal(board.modules.flatMap(x=>x.fronts).length+board.unassigned.length,rows.filter(x=>x.kind!=="modulo").length);
assert.equal(managerColumn("concluido"),"desenvolvida");
assert.equal(managerColumn("planejado"),"a_fazer");
for(const status of ["em_andamento","em_validacao","bloqueado"])assert.equal(managerColumn(status),"execucao");
assert.equal(managerFrontCode(rows[3]),"SHO-F12-1");
assert.equal(rows[0].code,"SHO");
assert.equal(managerBoard([]).modules.length,0);
const ui=fs.readFileSync("src/components/nucleo/NucleoManagerView.tsx","utf8");
const center=fs.readFileSync("src/components/nucleo/NucleoDevelopmentCenter.tsx","utf8");
const page=fs.readFileSync("src/pages/Nucleo.tsx","utf8");
assert(page.indexOf("Biblioteca local\n            </Button>")<page.indexOf("Visão do gestor\n            </Button>"));
assert(page.includes("aria-pressed={developmentMode && !managerMode}"));
assert(page.includes("aria-pressed={!developmentMode}"));
assert(page.includes("aria-pressed={managerMode}"));
assert(page.includes("<NucleoDevelopmentCenter managerMode={managerMode} />"));
assert(center.indexOf("if (!authorized) return (")<center.indexOf("<NucleoManagerView items={items}"));
assert(center.indexOf("if (loading) return (")<center.indexOf("<NucleoManagerView items={items}"));
assert(center.indexOf("if (readError) return (")<center.indexOf("<NucleoManagerView items={items}"));
assert(center.includes("snapshotUser.current===session?.user?.id&&!!session?.user?.id"));
assert(center.includes('hidden={managerMode} aria-hidden={managerMode}'));
assert(ui.includes("Resumo da frente")&&ui.includes("Contexto completo da frente"));
assert(!/<details[^>]*\sopen(?:\s|=|>)/.test(ui),"Both disclosure levels start closed");
assert(ui.includes("Registro integral da evolução e próxima ação"));
assert(ui.includes('item.status==="em_validacao"')&&ui.includes('item.status==="bloqueado"'));
assert(ui.includes("explicitNextActionExcerpt(action)")&&ui.includes("Consulte o contexto completo"));
assert(ui.includes("onClick={()=>open(module.id)}")&&ui.includes('onClick={()=>open("")}'));
assert(!/supabase|localStorage|\.insert\(|\.update\(|\.delete\(|\.rpc\(/.test(ui));
console.log("PASS manager view: canonical codes, hierarchy, status grouping, orphan/cycle handling, read-only, authorized snapshot, collapsed disclosures and original navigation");
