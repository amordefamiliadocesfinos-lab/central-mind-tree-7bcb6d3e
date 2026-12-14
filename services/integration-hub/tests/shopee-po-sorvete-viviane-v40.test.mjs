import test from 'node:test';
import assert from 'node:assert/strict';
import { mappingPhysicalBlocker } from '../src/shopee-mapping-physical-guard.mjs';
import { buildShopeeMappingPreview } from '../src/shopee-mapping-preview.mjs';
import { buildShopeeOrderProjectionPreview } from '../src/shopee-order-projection-preview.mjs';
import { DU_PORTO_PRODUCT_ID, DU_PORTO_FLAVOR_VARIANTS } from '../src/shopee-po-sorvete-adao-v12-contract.mjs';
import { DU_PORTO_VIVIANE_ACCOUNT_ID as A, DU_PORTO_VIVIANE_ITEM as I, DU_PORTO_VIVIANE_MODELS as M } from '../src/shopee-po-sorvete-viviane-v40-contract.mjs';
const scope={channelAccountId:A};
const item=(modelId,quantity=1)=>({itemId:I,modelId,quantity,itemName:'Pó para Sorvete Du Porto Kits 1, 2 ou 3 kg',modelName:'',discountedUnitPrice:50});
const mapping=(modelId)=>({id:'fixture-mapping',marketplace:'shopee',channel_account_id:A,external_item_id:I,external_model_id:modelId,components:M[modelId].flatMap((n,i)=>n?[{product_id:DU_PORTO_PRODUCT_ID,variant_id:DU_PORTO_FLAVOR_VARIANTS[i],physical_multiplier:n*1000,position:i,physical_identity:{active:true,unit:'g',presentation_factors:[1000]}}]:[])});
test('V40 PS1 Viviane admits every canonical composition and preserves quantity in full projection',()=>{
 assert.equal(Object.keys(M).length,77); assert.equal(Object.values(M).filter(c=>c.filter(Boolean).length>1).length,56);
 for(const [model,counts] of Object.entries(M)){
  const sold=item(model,2), m=mapping(model), payload={channelAccountId:A,orders:[{orderSn:'FIXTURE123',createdAt:'2026-12-14T00:00:00Z',items:[sold]}]};
  assert.equal(mappingPhysicalBlocker(sold,m,scope),null,model);
  const preview=buildShopeeMappingPreview(payload,[m],{marketplaceAccount:'Viviane',requirePhysicalValidation:true});
  const result=buildShopeeOrderProjectionPreview(payload,preview).orders[0];
  assert.equal(result.projectionStatus,'ready',model);assert.equal(result.candidate.items.reduce((sum,c)=>sum+c.quantity,0),counts.reduce((s,n)=>s+n,0)*2000,model);
 }
});
test('real failed models preserve exact flavors and reject same mass with incorrect split',()=>{
 assert.deepEqual(M['229453945417'],[0,0,0,1,1,0,0]);assert.deepEqual(M['229453945414'],[0,1,0,1,0,0,0]);
 const x=item('229453945417'), m=mapping(x.modelId); m.components[0].variant_id=DU_PORTO_FLAVOR_VARIANTS[0];assert.notEqual(mappingPhysicalBlocker(x,m,scope),null);
});
test('Viviane PS1 denies foreign account, unknown model, missing component, invalid unit/factor/quantity',()=>{
 const x=item('229453945414'), fresh=()=>mapping(x.modelId);
 assert.equal(mappingPhysicalBlocker(x,fresh(),{channelAccountId:'foreign'}),'du_porto_account_unverified');
 assert.equal(mappingPhysicalBlocker({...x,modelId:'999'},fresh(),scope),'du_porto_model_unverified');
 for(const corrupt of [m=>m.components.pop(),m=>m.components[0].physical_multiplier=999,m=>m.components[0].physical_identity.active=false,m=>m.components[0].physical_identity.unit='kg',m=>m.components[0].physical_identity.presentation_factors=[],m=>m.components[1].variant_id=m.components[0].variant_id]){const m=fresh();corrupt(m);assert.notEqual(mappingPhysicalBlocker(x,m,scope),null);}
 assert.equal(mappingPhysicalBlocker({...x,quantity:0},fresh(),scope),'physical_quantity_invalid');
 assert.equal(mappingPhysicalBlocker({...x,quantity:2147483647},fresh(),scope),'physical_quantity_invalid');
});

import { createHash } from 'node:crypto';
import { DU_PORTO_VIVIANE_PS2_ITEM as I2, DU_PORTO_VIVIANE_PS2_MODELS as M2 } from '../src/shopee-po-sorvete-viviane-v40-contract.mjs';
const item2=(modelId,quantity=1)=>({...item(modelId,quantity),itemId:I2,itemName:'Pó para Sorvete Du Porto Kits 5kg 10kg 15kg'});
const mapping2=modelId=>({id:'fixture-ps2',marketplace:'shopee',channel_account_id:A,external_item_id:I2,external_model_id:modelId,components:M2[modelId].flatMap((n,i)=>n?[{product_id:DU_PORTO_PRODUCT_ID,variant_id:DU_PORTO_FLAVOR_VARIANTS[i],physical_multiplier:n*1000,position:i,physical_identity:{active:true,unit:'g',presentation_factors:[1000]}}]:[])});
test('V40 PS2: exact frozen 77 models, complete projection and canonical fingerprint',()=>{
 assert.equal(Object.keys(M2).length,77);assert.equal(Object.values(M2).filter(c=>c.filter(Boolean).length>1).length,56);
 const canonical=Object.entries(M2).sort(([a],[b])=>a.localeCompare(b)).map(([model,counts])=>model+':'+counts.map(n=>n.toString(16)).join('')).join('\n');
 assert.equal(createHash('sha256').update(canonical).digest('hex'),'f273a17574fa9930ac83ec66777dda2cee60e8980ab57d82241ffeb0b6f0d432');
 for(const [model,counts] of Object.entries(M2)){
  const sold=item2(model,2), m=mapping2(model), payload={channelAccountId:A,orders:[{orderSn:'FIXTUREPS2',createdAt:'2026-12-14T00:00:00Z',items:[sold]}]};
  assert.ok([5,10,15].includes(counts.reduce((s,n)=>s+n,0)),model);
  assert.equal(mappingPhysicalBlocker(sold,m,scope),null,model);
  const result=buildShopeeOrderProjectionPreview(payload,buildShopeeMappingPreview(payload,[m],{marketplaceAccount:'Viviane',requirePhysicalValidation:true})).orders[0];
  assert.equal(result.projectionStatus,'ready',model);
  assert.deepEqual(result.candidate.items.map(c=>[c.variant_id,c.quantity]).sort(),m.components.map(c=>[c.variant_id,c.physical_multiplier*2]).sort(),model);
 }
});
test('V40 PS2: reject foreign account, cross-item model, wrong split and quantity',()=>{
 const model='228816227260',sold=item2(model),fresh=()=>mapping2(model);
 assert.deepEqual(M2[model],[0,0,0,5,0,0,5]);
 assert.equal(mappingPhysicalBlocker(sold,fresh(),{channelAccountId:'foreign'}),'du_porto_account_unverified');
 assert.equal(mappingPhysicalBlocker(sold,{...fresh(),channel_account_id:'foreign'},scope),'du_porto_account_unverified');
 assert.equal(mappingPhysicalBlocker({...sold,modelId:Object.keys(M)[0]},fresh(),scope),'du_porto_model_unverified');
 assert.equal(mappingPhysicalBlocker({...sold,itemId:I},fresh(),scope),'du_porto_model_unverified');
 for(const corrupt of [m=>m.components.pop(),m=>{m.components[0].physical_multiplier=4000;m.components[1].physical_multiplier=6000},m=>m.components[0].physical_identity.active=false,m=>m.components[0].physical_identity.unit='kg',m=>m.components[0].physical_identity.presentation_factors=[],m=>m.components[1].variant_id=m.components[0].variant_id]){const m=fresh();corrupt(m);assert.notEqual(mappingPhysicalBlocker(sold,m,scope),null);}
 assert.equal(mappingPhysicalBlocker({...sold,quantity:2147483647},fresh(),scope),'physical_quantity_invalid');
});
