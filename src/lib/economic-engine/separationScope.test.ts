import test from 'node:test';
import assert from 'node:assert/strict';
import { separationEconomicScope, separationEconomicKitId, type EconomicKitPresentation } from './separationScope.ts';
const item={id:'1',product_id:'alfajor',variant_id:'white',quantity:36,commercial_presentation_id:'h18',commercial_quantity:2,commercial_conversion_factor:18,physical_unit_label:'un'};
test('use persisted physical and commercial quantities',()=>{
 const s=separationEconomicScope([item]);
 assert.equal(s.ready,true);
 if(s.ready) assert.equal(s.commercialQuantity,2);
 assert.equal(separationEconomicScope([{...item,quantity:35}]).ready,false);
 assert.equal(separationEconomicScope([{...item,commercial_presentation_id:null}]).ready,false);
 assert.equal(separationEconomicScope([{...item,physical_unit_label:null}]).ready,false);
});
test('no automatic composition for groups or order with multiple lines',()=>{
 assert.equal(separationEconomicScope([{...item,commercial_group_id:'mix'}]).ready,false);
 assert.equal(separationEconomicScope([item,{...item,id:'2',variant_id:'dark'}]).ready,false);
 assert.equal(separationEconomicScope([]).ready,false);
});

const kit: EconomicKitPresentation = {
 id:'mixed-h18',product_id:'alfajor',variant_id:null,is_active:true,composition_mode:'composite',
 commercial_unit_label:'bandeja',conversion_factor:18,
 components:[{product_id:'alfajor',variant_id:'white',quantity:9},{product_id:'alfajor',variant_id:'dark',quantity:9}],
};
const mixed=[
 {...item,id:'1',commercial_group_id:'mix',commercial_presentation_id:kit.id,
  commercial_unit_label:'bandeja',commercial_quantity:8,commercial_conversion_factor:9,quantity:72},
 {...item,id:'2',variant_id:'dark',commercial_group_id:'mix',commercial_presentation_id:kit.id,
  commercial_unit_label:'bandeja',commercial_quantity:8,commercial_conversion_factor:9,quantity:72},
];
test('one canonical mixed group counts eight trays, not sixteen or 144',()=>{
 assert.equal(separationEconomicKitId(mixed),kit.id);
 assert.deepEqual(separationEconomicScope([...mixed].reverse(),kit),{
  ready:true,kind:'kit',productId:'alfajor',variantId:null,presentationId:kit.id,
  commercialQuantity:8,physicalQuantity:144,physicalUnit:'un',componentVariantIds:['dark','white'],
 });
});
test('kit cannot use a simple or inactive presentation or an unverified composition',()=>{
 for(const definition of [undefined,{...kit,id:'simple-h18'},{...kit,composition_mode:'single'},
  {...kit,is_active:false},{...kit,conversion_factor:17},{...kit,components:[]},
  {...kit,components:[kit.components[0],kit.components[0]]}]) {
  assert.equal(separationEconomicScope(mixed,definition).ready,false);
 }
});
test('reject mixed groups, variant substitution, duplicate lines, and inconsistent quantity/units',()=>{
 for(const patch of [
  {commercial_group_id:'second'},{commercial_presentation_id:'other'},
  {variant_id:'white'},{variant_id:'other'},{product_id:'other'},{id:'1'},
  {commercial_quantity:9},{commercial_conversion_factor:10},{quantity:71},
  {physical_unit_label:'g'},{commercial_unit_label:'caixa'},
 ]) assert.equal(separationEconomicScope([mixed[0],{...mixed[1],...patch}],kit).ready,false);
 assert.equal(separationEconomicScope([mixed[0],mixed[1],{...item,id:'3'}],kit).ready,false);
 assert.equal(separationEconomicScope([mixed[0]],kit).ready,false);
});
