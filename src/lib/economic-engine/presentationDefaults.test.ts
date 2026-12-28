import test from 'node:test';
import assert from 'node:assert/strict';
import {preferredPresentationConfiguration as choose,materialDraftFromConfiguration,pendingMatrixB3Costs} from './presentationDefaults.ts';

const cp='cp-A02';
const b2={id:'label',code:'B2-MATRIZ-V11-A02',block:'B2' as const,commercialPresentationId:cp,isZeroConfirmed:false};
const b3={id:'box',code:'B3-MATRIZ-V11-A02',block:'B3' as const,commercialPresentationId:cp,isZeroConfirmed:false};
const old={id:'old-h18',code:'B2-H18',block:'B2' as const,commercialPresentationId:cp,isZeroConfirmed:false};
const zero={id:'no-extra',code:'B3-SEM-EXTRA',block:'B3' as const,commercialPresentationId:cp,isZeroConfirmed:true};
const options=[old,zero,b2,b3];
const shopee={channel:'shopee',destination:null};
test('A02 chooses label-only matrix over historical H18 and preserves manual alternatives',()=>{
 assert.equal(choose(options,'B2',cp,1,shopee),'label');
 assert.ok(options.includes(old));
});
test('B3 is suggested only for one shipped offer, not for pickup or two offers',()=>{
 assert.equal(choose(options,'B3',cp,1,shopee),'box');
 assert.equal(choose(options,'B3',cp,1,{channel:'mercado_livre',destination:'transportadora'}),'box');
 assert.equal(choose(options,'B3',cp,1,{channel:'direto',destination:'transportadora'}),'box');
 assert.equal(choose(options,'B3',cp,1,{channel:'shopee',destination:'retirada_fabrica'}),null);
 assert.equal(choose(options,'B3',cp,1,{channel:'direto',destination:null}),null);
 assert.equal(choose(options,'B3',cp,2,shopee),null);
});
test('no blind selection for missing identity, inactive method, duplicated rules, zero or other presentation',()=>{
 assert.equal(choose(options,'B2',null,1,shopee),null);
 assert.equal(choose(options,'B3','other-cp',1,shopee),null);
 assert.equal(choose(options,'B2',cp,0,shopee),null);
 assert.equal(choose([old,zero],'B2',cp,1,shopee),null);
 assert.equal(choose([...options,{...b3,id:'duplicate'}],'B3',cp,1,shopee),null);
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
