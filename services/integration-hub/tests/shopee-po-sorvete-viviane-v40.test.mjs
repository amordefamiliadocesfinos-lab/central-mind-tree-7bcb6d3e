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
