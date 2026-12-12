"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ts=require("typescript"),vm=require("node:vm");
const read=p=>fs.readFileSync(p,"utf8");
const board=read("src/components/nucleo/NucleoManagerView.tsx"),center=read("src/components/nucleo/NucleoDevelopmentCenter.tsx"),component=read("src/components/nucleo/NucleoExpectedResult.tsx");
assert(board.includes("resultSchemaAvailable(item)")&&board.includes("resultAssessmentLabel(item)")&&board.includes("<NucleoExpectedResult item={item}/>"));
assert(center.includes("<NucleoExpectedResult item={selected}/>")&&center.includes("...resultKeys")&&center.includes("resultSchemaAvailable(selected)"));
assert(component.includes("Resultado esperado ainda não definido")&&component.includes("Estrutura de resultado indisponível"));
assert(component.includes("item.achieved_result")&&component.includes("item.result_evidence")&&component.includes("item.result_source"));
assert(!/supabase|\.insert\(|\.update\(|\.rpc\(/.test(component));
const box={exports:{}};
vm.runInNewContext(ts.transpileModule(read("src/lib/nucleo/operationalCommands.ts"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,box);
for(const code of ["MAP1","ASS1","CHK1","MET1"]){const cmd=box.exports.operationalCommands.find(x=>x.code===code);assert(cmd&&cmd.body.includes("resultado esperado")||cmd&&cmd.body.includes("resultado funcional verificável"));assert(cmd.source.includes("NUC-RE"));}
const projection=read("docs/architecture/u06/ASSUMPTION_PROJECTION_V1_READONLY.sql");
for(const key of ["user_need","expected_result","result_source","achieved_result","result_assessment","result_evidence"])assert.equal(projection.split("AS "+key).length-1,2);
assert(!/\b(INSERT|UPDATE|DELETE|ALTER|CREATE)\b/i.test(projection));
console.log("PASS RE02–RE04: apresentação compartilhada, escopo de escrita existente, continuidade dos quatro comandos e projeção de leitura");
