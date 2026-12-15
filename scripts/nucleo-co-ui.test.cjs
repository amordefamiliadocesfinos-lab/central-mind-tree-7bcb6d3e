const assert=require("node:assert/strict"), fs=require("node:fs");
const page=fs.readFileSync("src/pages/Nucleo.tsx","utf8"), ui=fs.readFileSync("src/components/nucleo/NucleoCoordinationCenter.tsx","utf8"), cat=fs.readFileSync("src/lib/nucleo/operationalCommands.ts","utf8");
assert(page.includes("aria-pressed={coordinationMode&&!knowledgeMode}")&&page.includes("hidden={!developmentMode||coordinationMode}")&&page.includes("{coordinationMode && <NucleoCoordinationCenter />}"));
for(const s of ["Central de Coordenação","Nova ordem","Disponibilizar ordem","Resultado esperado da ordem","Retorno do especialista","Diferença residual","Cancelar ordem","Piloto histórico","Aguardando acionamento"])assert(ui.includes(s),s);
assert(ui.includes('snap?.user===uid')&&ui.includes('eq("capability","nucleo_manage")')&&ui.includes('live.current===uid'));
assert(ui.includes('crypto.randomUUID()')&&ui.includes('Object.entries(row).some')&&ui.includes('eq("status","disponibilizada")'));
assert(!/\.from\("nucleo_development_workstreams"\)\.(insert|update|delete)/.test(ui));
assert(cat.includes('"code": "ORD1"')&&cat.includes("register_co_return"));
console.log("PASS CO independent navigation, authorization, issuance readback, cancellation and legacy reference");
