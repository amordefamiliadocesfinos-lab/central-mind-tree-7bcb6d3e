import test from 'node:test';
import assert from 'node:assert/strict';
import {preferredPresentationConfiguration as choose,materialDraftFromConfiguration,pendingMatrixB3Costs,matrixShippingFamily,matrixProductLabelCode,matrixChoiceFromRow,confirmedTapeRollLength,tapeQuantityForDisplay,tapeQuantityFromDisplay,FRAGILE_TAPE_PRODUCT_ID,resolvePrintReference,A4_PRINT_PRODUCT_ID,EPSON_INK_PRODUCT_ID} from './presentationDefaults.ts';

const cp='cp-A02';
const b2={id:'label',code:'B2-MATRIZ-V11-A02',block:'B2' as const,commercialPresentationId:cp,isZeroConfirmed:false};
const b3={id:'box',code:'B3-MATRIZ-V11-A02',block:'B3' as const,commercialPresentationId:null,isZeroConfirmed:false};
const old={id:'old-h18',code:'B2-H18',block:'B2' as const,commercialPresentationId:cp,isZeroConfirmed:false};
const zero={id:'no-extra',code:'B3-SEM-EXTRA',block:'B3' as const,commercialPresentationId:cp,isZeroConfirmed:true};
const options=[old,zero,b2,b3];
const shopee={channel:'shopee',destination:null};
const proof={productId:'62cf9f63-be04-4261-ad11-569028dd1125',physicalPerPresentation:18};
test('A02 chooses label-only matrix over historical H18 and preserves manual alternatives',()=>{
 assert.equal(choose(options,'B2',cp,1,shopee),'label');
 assert.ok(options.includes(old));
});
test('B3 is suggested only for one shipped offer, not for pickup or two offers',()=>{
 assert.equal(choose(options,'B3',cp,1,shopee,proof),'box');
 assert.equal(choose(options,'B3',cp,1,{channel:'mercado_livre',destination:'transportadora'},proof),'box');
 assert.equal(choose(options,'B3',cp,1,{channel:'direto',destination:'transportadora'},proof),'box');
 assert.equal(choose(options,'B3',cp,1,{channel:'shopee',destination:'retirada_fabrica'},proof),null);
 assert.equal(choose(options,'B3',cp,1,{channel:'direto',destination:null},proof),null);
 assert.equal(choose(options,'B3',cp,2,shopee,proof),null);
});
test('no blind selection for missing identity, inactive method, duplicated rules, zero or other presentation',()=>{
 assert.equal(choose(options,'B2',null,1,shopee),null);
 assert.equal(choose(options,'B3',cp,1,shopee),null,'sem prova física B3 não sugere');
 assert.equal(choose(options,'B3',cp,1,shopee,{...proof,physicalPerPresentation:6}),null,'outra faixa não herda B3');
 assert.equal(choose(options,'B3',cp,1,shopee,{...proof,productId:'produto-incorreto'}),null,'identidade de produto não é presumida');
 assert.equal(choose(options,'B2',cp,0,shopee),null);
 assert.equal(choose([old,zero],'B2',cp,1,shopee),null);
 assert.equal(choose([...options,{...b3,id:'duplicate'}],'B3',cp,1,shopee,proof),null);
});

test('matrix shipment code is resolved from a verified physical identity, not by presentation FK',()=>{
 assert.equal(matrixShippingFamily(proof),'A02');
 assert.equal(matrixShippingFamily({...proof,physicalPerPresentation:6}),'A01');
 assert.equal(matrixShippingFamily({productId:'183c7829-8537-439c-9a90-1a762766c089',physicalPerPresentation:30}),'T02');
 assert.equal(matrixShippingFamily({productId:'92088a70-8cc0-40ef-a39d-564603df6866',physicalPerPresentation:1000}),'G11');
 assert.equal(matrixShippingFamily({productId:proof.productId,physicalPerPresentation:72}),'A04');
 assert.equal(matrixShippingFamily(undefined),null);
});

test('suggested physical materials are an editable draft, not a persisted observation',()=>{
 const rows=[
  {configuration_id:'label',component_product_id:'rotulo',component_variant_id:'alfajor',incidence:'I-A',quantity:1},
  {configuration_id:'box',component_product_id:'caixa',component_variant_id:'24x16x8',incidence:'I-P',quantity:2},
  {configuration_id:'box',component_product_id:'papelA4',component_variant_id:null,incidence:'I-P',quantity:2},
 ];
 const original=structuredClone(rows);
 const draft=materialDraftFromConfiguration(rows,{b2:'label',b3:'box'},2);
 assert.deepEqual(draft,[
  {key:'alfajor',block:'B2',quantity:'2'},
  {key:'24x16x8',block:'B3',quantity:'2'},
  {key:'papelA4',block:'B3',quantity:'2'},
 ]);
 assert.deepEqual(rows,original,'source settings cannot be mutated');
 assert.equal(materialDraftFromConfiguration([...rows,{...rows[1],incidence:'I-V'}],{b2:'label',b3:'box'},2),null,'volume without measured count stays pending');
 assert.equal(materialDraftFromConfiguration([...rows,rows[1]],{b2:'label',b3:'box'},2),null,'duplicate material refuses automatic draft');
 assert.equal(materialDraftFromConfiguration(rows,{b2:'label',b3:'box'},0),null);
});

test('unknown tape and ink cost block a false B3 complete amount across consumers',()=>{
 const rows=pendingMatrixB3Costs({id:'pilot-a02',block:'B3',notes:'[B3-PARCIAL] falta comprovar fita e tinta'});
 assert.equal(rows.length,2);
 assert.ok(rows.every(x=>x.block==='B3'&&x.amount===null&&x.costState==='APPLICABLE_VALUE_PENDING'&&x.knowledgeState==='UNKNOWN'));
 assert.equal(new Set(rows.map(x=>x.economicKey)).size,2);
 assert.deepEqual(pendingMatrixB3Costs({id:'no',block:'B2',notes:'[B3-PARCIAL]'}),[]);
 assert.deepEqual(pendingMatrixB3Costs({id:'complete',block:'B3',notes:null}),[]);
});

test('matrix extension matches all confirmed product/size groups; no cross-family inheritance',()=>{
 const expected=[
  ["62cf9f63-be04-4261-ad11-569028dd1125",36,"A03"],
  ["62cf9f63-be04-4261-ad11-569028dd1125",72,"A04"],
  ["183c7829-8537-439c-9a90-1a762766c089",60,"T03"],
  ["183c7829-8537-439c-9a90-1a762766c089",120,"T04"],
  ["141908ce-a550-47c6-b19a-095cd3ee18e7",7,"T06"],
  ["141908ce-a550-47c6-b19a-095cd3ee18e7",30,"T07"],
  ["141908ce-a550-47c6-b19a-095cd3ee18e7",60,"T08"],
  ["141908ce-a550-47c6-b19a-095cd3ee18e7",120,"T09"],
  ["f56418bc-9e5b-4291-971d-df2d70e1cba9",1000,"P01"],
  ["f56418bc-9e5b-4291-971d-df2d70e1cba9",2000,"P02"],
  ["f56418bc-9e5b-4291-971d-df2d70e1cba9",3000,"P03"],
  ["f56418bc-9e5b-4291-971d-df2d70e1cba9",5000,"P04"],
  ["f56418bc-9e5b-4291-971d-df2d70e1cba9",10000,"P05"],
  ["f56418bc-9e5b-4291-971d-df2d70e1cba9",15000,"P06"],
  ["f56418bc-9e5b-4291-971d-df2d70e1cba9",25000,"P07"]
 ] as const;
 for(const [productId,physicalPerPresentation,family] of expected){
  const verified={productId,physicalPerPresentation};
  assert.equal(matrixShippingFamily(verified),family);
  const cfg={id:family,code:'B3-MATRIZ-V11-'+family,block:'B3' as const,commercialPresentationId:null,isZeroConfirmed:false};
  assert.equal(choose([cfg],'B3','cp',1,shopee,verified),family);
  assert.equal(choose([cfg],'B3','cp',2,shopee,verified),null);
  assert.equal(choose([cfg],'B3','cp',1,{channel:'shopee',destination:'retirada_fabrica'},verified),null);
  assert.equal(choose([cfg],'B3','cp',1,shopee,{...verified,productId:'other'}),null);
 }
 assert.equal(matrixShippingFamily({productId:'183c7829-8537-439c-9a90-1a762766c089',physicalPerPresentation:8}),null,'cross-product degustation remains pending');
 assert.equal(matrixShippingFamily({productId:'62cf9f63-be04-4261-ad11-569028dd1125',physicalPerPresentation:108}),null,'108 requires its own B3 evidence');
 assert.equal(matrixShippingFamily({productId:'141908ce-a550-47c6-b19a-095cd3ee18e7',physicalPerPresentation:720}),null,'unconfirmed wholesale stays pending');
 assert.equal(matrixShippingFamily({productId:'92088a70-8cc0-40ef-a39d-564603df6866',physicalPerPresentation:3000}),null,'Glucodry 3 kg does not inherit P03');
 const pending=pendingMatrixB3Costs({id:'P01',block:'B3',notes:'[B3-PARCIAL] [B3-FITA-NAO-INFORMADA]'});
 assert.ok(pending.some(x=>x.itemName.includes('uso não informado')));
 assert.ok(pending.every(x=>x.amount===null));
});

test('exact purchased package profiles never equate different weights sharing one physical factor',()=>{
 const expected=[["908ee0d8-c603-4e71-afb2-133994e89e7a","6e757550-a9b6-4644-8164-8c802760e373",2,"G07"],["7fe94e4f-a5f3-45b0-837f-b103b724ed5e","6e757550-a9b6-4644-8164-8c802760e373",2,"G09"],["c53b2af6-a106-4e71-8b2e-d51810b50ac8","6e757550-a9b6-4644-8164-8c802760e373",1,"G06"],["835c11b2-71e2-4f93-ab9a-d434dedf48a6","6e757550-a9b6-4644-8164-8c802760e373",1,"G10"],["cd0d4412-77ee-4629-b803-60f3b9df8aab","6e757550-a9b6-4644-8164-8c802760e373",1,"G08"],["d095c86c-a1b8-4675-ab1a-f8189e01d567","788f7d5a-276c-49c8-8171-cccf7621e2fe",1,"G04"],["8d3b07cf-21bf-4718-9193-9c12755495d6","788f7d5a-276c-49c8-8171-cccf7621e2fe",1,"G02"],["92b78b4a-0fad-4fbf-bae1-7bce6fd236c8","788f7d5a-276c-49c8-8171-cccf7621e2fe",1,"G05"],["c8c13269-ef16-4e46-ae94-5bb7dfad0fe7","788f7d5a-276c-49c8-8171-cccf7621e2fe",1,"G01"],["436f829d-d7a2-4c9f-96b9-cef094acc754","788f7d5a-276c-49c8-8171-cccf7621e2fe",1,"G03"],["8dd3b126-36bd-4bb2-a695-bdbfefdc8507","92088a70-8cc0-40ef-a39d-564603df6866",25000,"G12"],["99b06603-c353-4ac6-91ae-ec8a94c65600","c4580ad6-e53a-4a36-9696-a65f2a95da00",1,"B02"],["fe7a5361-d53e-44ba-a340-1ba3079a3b5b","c4580ad6-e53a-4a36-9696-a65f2a95da00",1,"B02"],["df51e803-6c4f-4937-ab89-d539e656673f","c4580ad6-e53a-4a36-9696-a65f2a95da00",22,"B01"],["7d58e96e-9ba6-462d-a27a-625d0f4de9bf","c4580ad6-e53a-4a36-9696-a65f2a95da00",22,"B01"]] as const;
 for(const [id,productId,factor,family] of expected){
  const evidence={productId,physicalPerPresentation:factor};
  const cfg={id:family,code:'B3-MATRIZ-V11-'+family,block:'B3' as const,commercialPresentationId:null,isZeroConfirmed:false};
  assert.equal(matrixShippingFamily(evidence,id),family);
  assert.equal(choose([cfg],'B3',id,1,shopee,evidence),family);
  assert.equal(choose([cfg],'B3',id,1,shopee,{...evidence,physicalPerPresentation:factor+1}),null);
  assert.equal(choose([cfg],'B3',id,1,shopee,{...evidence,productId:'other'}),null);
  assert.equal(choose([cfg],'B3',id,1,{channel:'direto',destination:'retirada_fabrica'},evidence),null);
  assert.equal(choose([cfg],'B3',id,2,shopee,evidence),null);
  assert.equal(choose([cfg],'B3','unknown',1,shopee,evidence),null);
 }
 const gel={productId:'6e757550-a9b6-4644-8164-8c802760e373',physicalPerPresentation:2};
 assert.equal(matrixShippingFamily(gel,'908ee0d8-c603-4e71-afb2-133994e89e7a'),'G07');
 assert.equal(matrixShippingFamily(gel,'7fe94e4f-a5f3-45b0-837f-b103b724ed5e'),'G09');
 assert.equal(matrixShippingFamily(gel),null);
 assert.equal(matrixShippingFamily({productId:'92088a70-8cc0-40ef-a39d-564603df6866',physicalPerPresentation:1},'8dd3b126-36bd-4bb2-a695-bdbfefdc8507'),null,'old sack factor must never suggest the 25kg profile');
});
test('missing external packaging stays a separate applicable cost pending, never zero',()=>{
 const rows=pendingMatrixB3Costs({id:'G03',block:'B3',notes:'[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] [B3-EMBALAGEM-NAO-INFORMADA]'});
 assert.equal(rows.length,3);
 assert.ok(rows.some(x=>x.itemName.includes('Embalagem externa')));
 assert.ok(rows.every(x=>x.amount===null&&x.costState==='APPLICABLE_VALUE_PENDING'));
});

test('both Separation consumers use the exact commercial presentation before filtering B3 profiles',async()=>{
 const {readFileSync}=await import('node:fs');
 const hook=readFileSync(new URL('../../hooks/useEconomicB2B3.ts',import.meta.url),'utf8');
 const observation=readFileSync(new URL('../../components/operations/PreparationObservationPanel.tsx',import.meta.url),'utf8');
 assert.ok(hook.includes('matrixShippingFamily({productId,physicalPerPresentation:autoSuggestion?.physicalPerPresentation},commercialPresentationId)'));
 assert.ok(observation.includes('matrixShippingFamily({productId:suggestedProductId,physicalPerPresentation:suggestedFactor},suggestedPresentationId)'));
});

test('family labels use one reusable physical identity without overwriting specific configurations',()=>{
 const gel={productId:'6e757550-a9b6-4644-8164-8c802760e373',physicalPerPresentation:2};
 const id='908ee0d8-c603-4e71-afb2-133994e89e7a';
 const label=matrixChoiceFromRow({id:'universal',code:'B2-MATRIZ-V11-ROTULO-PORTOGEL',block:'B2',commercial_presentation_id:null,is_zero_confirmed:false});
 assert.equal(matrixProductLabelCode(gel,id),label.code);
 assert.equal(choose([label],'B2',id,2,shopee,gel),'universal');
 assert.equal(choose([label],'B2',id,1,{channel:'direto',destination:'retirada_fabrica'},gel),'universal');
 assert.equal(choose([label],'B2','unknown',1,shopee,gel),null);
 assert.equal(choose([label],'B2',id,1,shopee,{...gel,physicalPerPresentation:1}),null);
 assert.equal(choose([label],'B2',id,1,shopee),null);
 assert.equal(choose([label,{...label,id:'duplicate'}],'B2',id,1,shopee,gel),null);
 const specific={id:'specific',code:'B2-MATRIZ-V11-SPECIFIC',block:'B2' as const,commercialPresentationId:id,isZeroConfirmed:false};
 assert.equal(choose([label,specific],'B2',id,1,shopee,gel),'specific');
 assert.equal(choose([label,{...specific,isZeroConfirmed:true}],'B2',id,1,shopee,gel),null);
 assert.equal(matrixProductLabelCode({productId:'92088a70-8cc0-40ef-a39d-564603df6866',physicalPerPresentation:3000},'d29c40bf-f93a-4d35-9788-1a24d1e73f54'),null,'kit 3×1 needs separate quantity evidence');
 assert.equal(matrixProductLabelCode({productId:'f56418bc-9e5b-4291-971d-df2d70e1cba9',physicalPerPresentation:3000},'verified-du-porto'),'B2-MATRIZ-V11-ROTULO-DUPORTO');
});
test('confirmed tape length displays metres and persists roll fractions without inventing cost',()=>{
 const length=confirmedTapeRollLength(FRAGILE_TAPE_PRODUCT_ID,'un',{comprimento_rolo_m:300});
 assert.equal(length,300);
 assert.equal(confirmedTapeRollLength('other','un',{comprimento_rolo_m:300}),null);
 assert.equal(confirmedTapeRollLength(FRAGILE_TAPE_PRODUCT_ID,'m',{comprimento_rolo_m:300}),null);
 assert.equal(confirmedTapeRollLength(FRAGILE_TAPE_PRODUCT_ID,'un',{}),null);
 assert.equal(tapeQuantityFromDisplay('1.5',length),'0.005');
 assert.equal(tapeQuantityFromDisplay('2',length),'0.006666666667');
 assert.equal(tapeQuantityForDisplay('0.006666666667',length),'2');
 assert.equal(tapeQuantityFromDisplay('',length),'');
 assert.equal(tapeQuantityForDisplay('0.005',length),'1.5');
 const cfg={id:'p',block:'B3',notes:'[B3-PARCIAL] [B3-FITA-CONVERTIDA]'} as const;
 assert.equal(pendingMatrixB3Costs(cfg,true).length,1);
 assert.equal(pendingMatrixB3Costs(cfg,false).length,2,'missing physical line must not silently clear tape');
 assert.ok(pendingMatrixB3Costs(cfg,true).every(x=>x.amount===null));
});
test('draft and consultative hook share the label resolver and normalized row keys',async()=>{
 const {readFileSync}=await import('node:fs');
 const hook=readFileSync(new URL('../../hooks/useEconomicB2B3.ts',import.meta.url),'utf8');
 const observation=readFileSync(new URL('../../components/operations/PreparationObservationPanel.tsx',import.meta.url),'utf8');
 assert.ok(hook.includes('matrixProductLabelCode(proof,commercialPresentationId)'));
 assert.ok(observation.includes('const normalized=configs.map(matrixChoiceFromRow)'));
 assert.ok(observation.includes("preferredPresentationConfiguration(normalized,'B2'"));
 assert.ok(observation.includes('tapeQuantityFromDisplay(e.target.value,tapeLength(l.key))'));
});

test('configured-cost reader uses the actual generated database FK hints',async()=>{
 const {readFileSync}=await import('node:fs');
 const hook=readFileSync(new URL('../../hooks/useEconomicB2B3.ts',import.meta.url),'utf8');
 const schema=readFileSync(new URL('../../integrations/supabase/types.ts',import.meta.url),'utf8');
 const table=schema.slice(schema.indexOf('economic_cost_configuration_components: {'),schema.indexOf('economic_cost_configurations: {'));
 const actual=[...table.matchAll(/foreignKeyName: "([^"]+)"/g)].map(m=>m[1]);
 const product=hook.match(/component:products!([\w_]+)\(/)?.[1];
 const variant=hook.match(/component_variant:product_variants!([\w_]+)\(/)?.[1];
 assert.ok(product&&actual.includes(product),'products relationship hint matches generated DB metadata');
 assert.ok(variant&&actual.includes(variant),'variant relationship hint matches generated DB metadata');
 assert.ok(table.includes('columns: ["component_product_id"]'));
 assert.ok(table.includes('columns: ["component_variant_id"]'));
});
test('verified presentation and incomplete subtotal use non-contradictory UI language',async()=>{
 const {readFileSync}=await import('node:fs');
 const ui=readFileSync(new URL('../../components/operations/SeparationEconomicPreview.tsx',import.meta.url),'utf8');
 assert.ok(ui.includes('Apresentação reconhecida na consulta'));
 assert.ok(ui.includes('verification?.orderId===order.id'));
 assert.ok(!ui.includes('formatCurrency(summary?.knownNetAmount??0)'));
 assert.ok(!ui.includes('faltam fita e tinta'));
});

test('print policy applies one separately estimated impression only to an exact two-sheet order pattern',()=>{
 const cfg={id:'profile',block:'B3' as const,notes:'[B3-PARCIAL] [B3-FITA-CONVERTIDA]'};
 const rate=resolvePrintReference([{id:'rate',rule_version:'v1',effective_from:'2026-12-29',effective_to:null,parameters:{centsPerPrint:3}}],'2026-12-29');
 assert.ok(rate);
 const sheet={componentProductId:A4_PRINT_PRODUCT_ID,componentVariantId:null,unit:'un',incidence:'I-P',quantity:2};
 const result=pendingMatrixB3Costs(cfg,true,{rate,lines:[sheet]});
 assert.equal(result.length,1);assert.equal(result[0].amount,.03);assert.equal(result[0].quantity,1);
 assert.equal(result[0].numericNature,'ESTIMATED');assert.equal(result[0].sourceEntity,'economic_rule_versions');
 assert.equal(result[0].incidence,'I-P');
 assert.equal(pendingMatrixB3Costs(cfg,true,{rate:{...rate!,cents:7},lines:[sheet]})[0].amount,.07);
 for(const lines of [[],[{...sheet,quantity:1}],[{...sheet,incidence:'I-A'}],[sheet,sheet],[sheet,{...sheet,componentProductId:EPSON_INK_PRODUCT_ID}]]){
  assert.equal(pendingMatrixB3Costs(cfg,true,{rate,lines})[0].amount,null);
 }
 assert.equal(pendingMatrixB3Costs({...cfg,notes:null},true,{rate,lines:[sheet]}).length,0);
 assert.equal(pendingMatrixB3Costs({...cfg,block:'B2'},true,{rate,lines:[sheet]}).length,0);
});
test('print rate fails closed when missing, historical, conflicting or disabled',()=>{
 const row={id:'rate',rule_version:'v1',effective_from:'2026-12-29',effective_to:null,parameters:{centsPerPrint:3}};
 assert.equal(resolvePrintReference([row],'2026-12-28'),null);
 assert.equal(resolvePrintReference([row,{...row,id:'conflict'}],'2026-12-29'),null);
 assert.equal(resolvePrintReference([{...row,parameters:{centsPerPrint:null}}],'2026-12-29'),null);
 assert.equal(resolvePrintReference([{...row,parameters:{centsPerPrint:0}}],'2026-12-29'),null);
 assert.equal(resolvePrintReference([{...row,effective_to:'2026-12-29'}],'2026-12-30'),null);
});
