import test from 'node:test';
import assert from 'node:assert/strict';
import { separationEconomicScope } from './separationScope.ts';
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
