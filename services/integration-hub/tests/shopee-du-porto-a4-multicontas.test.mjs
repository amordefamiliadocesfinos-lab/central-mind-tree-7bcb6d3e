import test from 'node:test';
import assert from 'node:assert/strict';
import { mappingPhysicalBlocker } from '../src/shopee-mapping-physical-guard.mjs';
import { DU_PORTO_A4_ITEMS } from '../src/shopee-po-sorvete-a4-multicontas-contract.mjs';
import { DU_PORTO_ADAO_V12_MODELS, DU_PORTO_ADAO_ACCOUNT_ID, DU_PORTO_PRODUCT_ID, DU_PORTO_FLAVOR_VARIANTS } from '../src/shopee-po-sorvete-adao-v12-contract.mjs';
import { DU_PORTO_VIVIANE_ACCOUNT_ID, DU_PORTO_VIVIANE_ITEM, DU_PORTO_VIVIANE_MODELS } from '../src/shopee-po-sorvete-viviane-v40-contract.mjs';

function fixture(account, itemId, modelId, counts, quantity=1) {
  const components = counts.flatMap((count,i) => count ? [{
    product_id: DU_PORTO_PRODUCT_ID, variant_id: DU_PORTO_FLAVOR_VARIANTS[i],
    physical_multiplier: count*1000,
    physical_identity: {active:true,unit:'g',presentation_factors:[1000]},
  }] : []);
  return {item:{itemId,modelId,quantity}, mapping:{channel_account_id:account,
    external_item_id:itemId,external_model_id:modelId,components},scope:{channelAccountId:account}};
}
const check = ({item,mapping,scope}) => mappingPhysicalBlocker(item,mapping,scope);
test('A4: 644 exact Du Porto models across four accounts; 406 new, 238 preserved', () => {
  const accounts = new Map();
  function exercise(account,itemId,model,counts) {
    accounts.set(account,(accounts.get(account)||0)+1);
    assert.equal(check(fixture(account,itemId,model,counts)),null,itemId+'|'+model);
    assert.equal(check(fixture(account,itemId,model,counts,2)),null);
    const wrong=fixture(account,itemId,model,counts);
    wrong.mapping.components[0].physical_multiplier+=1000;
    assert.notEqual(check(wrong),null);
  }
  let added=0;
  for (const [item,{account,models}] of Object.entries(DU_PORTO_A4_ITEMS)) {
    for (const [model,counts] of Object.entries(models)) {
      exercise(account,item,model,counts); added++;
      const cross=fixture(account,item,model,counts);
      cross.scope.channelAccountId='b4027369-5abf-4ac1-ab24-862334fae892';
      assert.equal(check(cross),'du_porto_account_unverified');
    }
  }
  assert.equal(added,406);
  for (const [key,counts] of Object.entries(DU_PORTO_ADAO_V12_MODELS)) {
    const [item,model]=key.split('|'); exercise(DU_PORTO_ADAO_ACCOUNT_ID,item,model,counts);
  }
  for (const [model,counts] of Object.entries(DU_PORTO_VIVIANE_MODELS))
    exercise(DU_PORTO_VIVIANE_ACCOUNT_ID,DU_PORTO_VIVIANE_ITEM,model,counts);
  assert.deepEqual([...accounts.values()].sort(),[161,161,161,161]);
});
test('Priscila observed 3kg kit: Coco + Maracujá + Leitinho, fail closed on altered evidence', () => {
  const account='f81cb160-badf-4382-863e-b8fd78bdfe7a', item='23199471609', model='238818375602';
  assert.deepEqual(DU_PORTO_A4_ITEMS[item].models[model],[1,0,1,1,0,0,0]);
  const fresh=()=>fixture(account,item,model,[1,0,1,1,0,0,0]);
  assert.equal(check(fresh()),null);
  const mutations=[
    f=>f.item.modelId='unknown',
    f=>f.mapping.external_model_id='unknown',
    f=>f.mapping.external_item_id='unknown',
    f=>f.mapping.channel_account_id=DU_PORTO_VIVIANE_ACCOUNT_ID,
    f=>f.mapping.components[0].physical_identity.active=false,
    f=>f.mapping.components[0].physical_identity.presentation_factors=[],
    f=>f.mapping.components[0].physical_identity.unit='kg',
    f=>f.mapping.components[0].variant_id=DU_PORTO_FLAVOR_VARIANTS[1],
    f=>f.mapping.components[1].variant_id=f.mapping.components[0].variant_id,
    f=>f.mapping.components.pop(),
    f=>f.item.quantity=0,
    f=>f.item.quantity=1000000
  ];
  for (const mutate of mutations) { const f=fresh();mutate(f);assert.notEqual(check(f),null); }
});
