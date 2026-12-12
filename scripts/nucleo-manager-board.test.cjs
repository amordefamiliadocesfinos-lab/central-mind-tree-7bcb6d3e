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
assert(page.indexOf("Visão do gestor\n            </Button>")<page.indexOf("Biblioteca local\n            </Button>"));
assert(page.includes("const [managerMode, setManagerMode] = useState(true)"));
assert(page.includes("aria-pressed={developmentMode && !managerMode && !coordinationMode && !knowledgeMode}"));
assert(page.includes("aria-pressed={!developmentMode && !knowledgeMode}"));
assert(page.includes("aria-pressed={managerMode&&!knowledgeMode}"));
assert(page.includes("<NucleoDevelopmentCenter managerMode={managerMode} />"));
assert(center.indexOf("if (!authorized) return (")<center.indexOf("<NucleoManagerView uid={session.user.id} items={items}"));
assert(center.indexOf("if (loading) return (")<center.indexOf("<NucleoManagerView uid={session.user.id} items={items}"));
assert(center.indexOf("if (readError) return (")<center.indexOf("<NucleoManagerView uid={session.user.id} items={items}"));
assert(center.includes("snapshotUser.current===session?.user?.id&&!!session?.user?.id"));
assert(center.includes('hidden={managerMode} aria-hidden={managerMode}'));
assert(ui.includes("line-clamp-4")&&ui.includes("Contexto completo da frente"));
assert(!/<details[^>]*\sopen(?:\s|=|>)/.test(ui),"Card summaries start closed");
assert(ui.includes("Registro integral da evolução e próxima ação"));
assert(ui.includes('item.status==="em_validacao"')&&ui.includes('item.status==="bloqueado"'));
assert(ui.includes("explicitNextActionExcerpt(original)")&&ui.includes("Consulte o contexto completo"));
assert(ui.includes("onClick={()=>open(module.id)}")&&ui.includes('onClick={()=>open("")}'));
// The full context must be a sibling of the hidden board, not a nested disclosure.
const card=ui.slice(ui.indexOf("function FrontCard("),ui.indexOf("function FrontContext("));
const detail=ui.slice(ui.indexOf("function FrontContext("),ui.indexOf("export default function NucleoManagerView"));
assert(card.includes("onClick={()=>onOpenContext(item.id)}"));
assert.equal((card.match(/<details\b/g)||[]).length,1,"Front summary expands in place");
assert(card.includes("item.description")&&card.includes("humanNucleusState(item.status)")&&card.includes("item.evidence_state"));
assert(detail.includes("Histórico, escopo e evidências"));
assert(!card.includes("Registro integral da evolução e próxima ação"));
for(const label of ["Título original","Frente principal","Situação registrada","Responsável declarado","Descrição integral","Registro integral da evolução e próxima ação","Critério de aceite","Impedimento registrado","Evidência declarada","Nota de evidência"])assert(detail.includes(label),label);
assert(detail.includes("value={item.next_action}")&&detail.includes("value={item.description}"));
assert(ui.includes("const selectedFront=(selected?selected.fronts:board.unassigned).find(item=>item.id===selectedFrontId)"));
assert(ui.indexOf("<FrontContext item={selectedFront}")<ui.indexOf("hidden={!!selectedFrontId}"));
assert(ui.includes("Voltar às frentes")&&ui.includes("Voltar aos módulos"));
assert(ui.includes('setSelectedFrontId("");requestAnimationFrame'));
assert(ui.includes("document.getElementById")&&ui.includes("detailHeading.current?.focus()"));
assert(ui.includes("Frente indisponível nesta consulta"));
assert(ui.includes("<FrontTree items={selected.fronts}")&&ui.includes("<NucleoManagerNotes"));
assert(!/supabase|localStorage|\.insert\(|\.update\(|\.delete\(|\.rpc\(/.test(ui));
console.log("PASS manager view: canonical codes, hierarchy, status grouping, orphan/cycle handling, read-only, authorized snapshot, collapsed disclosures and original navigation");
