import test from 'node:test';
import assert from 'node:assert/strict';
import {preferredPresentationConfiguration as choose,materialDraftFromConfiguration,pendingMatrixB3Costs,matrixShippingFamily} from './presentationDefaults.ts';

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
