const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
const vm=require("node:vm");
const source=fs.readFileSync("src/lib/nucleo/expectationJourney.ts","utf8");
const exportsObj={};
vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:exportsObj});
const {expectationJourney}=exportsObj;
const flags=(...args)=>Array.from(expectationJourney(...args),s=>s.done);
assert.deepEqual(flags("",null,false,null),[true,false,false,false,false,false,false]);
for(const status of ["disponibilizada","bloqueada","cancelada"])assert.deepEqual(flags(status,null,false,null),[true,true,false,false,false,false,false]);
for(const decision of [null,"refinar","recusar"])assert.deepEqual(flags("entregue",decision,false,null),[true,true,true,false,false,false,false]);
assert.deepEqual(flags("entregue","aprovar",false,null),[true,true,true,true,false,false,false]);
const planned={status:"planejado",result_assessment:"nao_avaliado"};
assert.deepEqual(flags("entregue","aprovar",true,planned),[true,true,true,true,true,false,false]);
assert.deepEqual(flags("entregue","aprovar",true,{...planned,status:"concluido"}),[true,true,true,true,true,false,false]);
const proved={status:"concluido",evidence_state:"comprovada",achieved_result:"Entrega",result_evidence:"Prova",result_assessment:"nao_avaliado"};
assert.deepEqual(flags("entregue","aprovar",true,proved),[true,true,true,true,true,true,false]);
for(const result_assessment of ["atendido","parcialmente_atendido","nao_atendido"]){
 assert.deepEqual(flags("entregue","aprovar",true,{...proved,result_assessment}),[true,true,true,true,true,true,true]);
 assert.deepEqual(flags("entregue","aprovar",true,{...proved,status:"em_validacao",result_assessment}),[true,true,true,true,true,false,true]);
}
const ui=fs.readFileSync("src/components/nucleo/NucleoExpectationDecision.tsx","utf8");
assert.equal((ui.match(/\.insert\(row\)/g)||[]).length,1);
assert.equal((ui.match(/type="checkbox"/g)||[]).length,1);
assert.ok(ui.includes('aria-expanded={editing||!completeProposal}'));
assert.ok(ui.includes('Não autoriza código, dados, permissões, produção ou etapas posteriores.'));
const intake=fs.readFileSync("src/components/nucleo/NucleoManagerExpectations.tsx","utf8");
assert.ok(intake.includes("Ver parecer, evidências e diferença residual"));
assert.ok(intake.includes('order?.status==="entregue"&&order.return_request'));
console.log("PASS EXP03.6: factual checklist, partial/negative assessment, disclosure and confirmation guards");


const React=require("react");
const {renderToStaticMarkup}=require("react-dom/server");
const progressSource=fs.readFileSync("src/components/nucleo/NucleoExpectationProgress.tsx","utf8");
const progressExports={};
vm.runInNewContext(ts.transpileModule(progressSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports:progressExports,require:id=>id==="@/lib/nucleo/expectationJourney"?exportsObj:require(id)});
const renderProgress=(props)=>renderToStaticMarkup(React.createElement(progressExports.default,props));
const real=renderProgress({orderStatus:"entregue",decision:"aprovar",verified:true,front:planned});
assert.ok(real.includes('aria-valuenow="5"')&&real.includes('aria-valuemax="7"')&&real.includes("5/7 confirmados"));
assert.ok(real.includes("Próximo marco não confirmado")&&real.includes("não percentual de desenvolvimento"));
assert.ok(real.includes("bg-[#34a853]")&&real.includes("ring-[#1a73e8]")&&real.includes("bg-[#edf4ff]"));
const empty=renderProgress({});
assert.ok(empty.includes('aria-valuenow="1"'));
for(const [props,label] of [[{orderStatus:"bloqueada"},"Jornada bloqueada"],[{orderStatus:"cancelada"},"Diagnóstico cancelado"],[{orderStatus:"entregue",decision:"recusar"},"Proposta recusada"],[{orderStatus:"entregue",decision:"refinar"},"Ajuste solicitado"],[{orderStatus:"entregue",decision:"aprovar",verified:true,front:{...planned,status:"bloqueado"}},"Jornada bloqueada"]]){
 const html=renderProgress(props);
 assert.ok(html.includes(label)&&!html.includes("Próximo marco não confirmado"));
}
const evaluated=renderProgress({orderStatus:"entregue",decision:"aprovar",verified:true,front:{...proved,result_assessment:"nao_atendido"}});
assert.ok(evaluated.includes('aria-valuenow="7"')&&evaluated.includes("nem aceite da expectativa"));
assert.ok(ui.includes("border-l-[#1a73e8]")&&ui.includes("o acionamento é manual"));
console.log("PASS EXP03.6 palette: actual SSR milestone count, accessible progress and halted states");
