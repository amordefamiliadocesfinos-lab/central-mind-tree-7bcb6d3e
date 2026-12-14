import test from 'node:test';
import assert from 'node:assert/strict';
import {auditCatalog} from '../scripts/sho12-catalog.mjs';
import {DU_PORTO_PRODUCT_ID as product_id,DU_PORTO_FLAVOR_VARIANTS as flavors} from '../src/shopee-po-sorvete-adao-v12-contract.mjs';
import {DU_PORTO_VIVIANE_ACCOUNT_ID as account,DU_PORTO_VIVIANE_ITEM as item,DU_PORTO_VIVIANE_MODELS as models} from '../src/shopee-po-sorvete-viviane-v40-contract.mjs';

test('catalog audit validates 77 PS1 models and isolates inactive, duplicate and generic weight rules',async()=>{
 const mappings=Object.entries(models).map(([model,counts])=>({
  marketplace:'shopee',channel_account_id:account,external_item_id:item,external_model_id:model,
  components:counts.flatMap((n,i)=>n?[{product_id,variant_id:flavors[i],physical_multiplier:n*1000,position:i}]:[])
 }));
 const snapshot={mappings,products:[{id:product_id,is_active:true,unit:'g'}],
  product_variants:flavors.map(id=>({id,product_id,is_active:true})),
  commercial_presentations:flavors.map(variant_id=>({product_id,variant_id,is_active:true,composition_mode:'single',conversion_factor:1000}))};
 assert.deepEqual(await auditCatalog(snapshot),{checked:77,accounts:1,review:[]});
 const multi=mappings.find(m=>m.components.length>1);
 for(const id of ['8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892',
  'd26c7a30-aa4a-4441-8012-600d70453689','f81cb160-badf-4382-863e-b8fd78bdfe7a'].filter(id=>id!==account))
  mappings.push({...multi,channel_account_id:id,external_item_id:'99999999999'});
 mappings.push(mappings[0]);
 const report=await auditCatalog(snapshot);
 assert.equal(report.accounts,4);
 assert.equal(report.review.filter(r=>r.review==='duplicate_identity').length,2);
 assert.equal(report.review.length,5);
 snapshot.products[0].is_active=false;
 assert.equal((await auditCatalog(snapshot)).review.length,mappings.length);
});
