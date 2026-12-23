import test from 'node:test';
import assert from 'node:assert/strict';
import { attachMappingPhysicalCatalog } from './mapping-physical-catalog.mjs';

const products=[{id:'p1',unit:'g',is_active:true,deleted_at:null},{id:'p2',unit:'un',is_active:true,deleted_at:null}];
const variants=[{id:'v1',product_id:'p1',unit:'g',is_active:true},{id:'v2',product_id:'p1',unit:'g',is_active:true}];
const cp=[
 {id:'cp-exact',product_id:'p1',variant_id:'v1',conversion_factor:1000,is_active:true,composition_mode:'single'},
 {id:'cp-other',product_id:'p1',variant_id:'v1',conversion_factor:2000,is_active:true,composition_mode:'single'},
 {id:'cp-inactive',product_id:'p1',variant_id:'v2',conversion_factor:1000,is_active:false,composition_mode:'single'},
 {id:'cp-kit',product_id:'p1',variant_id:null,conversion_factor:2000,is_active:true,composition_mode:'composite'},
];
function core(presentations=cp,fail=false){
 const rows={products,product_variants:variants,commercial_presentations:presentations};
 return {from(table){return {
   select(){return this;},
   in(){return this;},
   async limit(){return fail&&table==='commercial_presentations'?{error:{message:'unavailable'}}:{data:rows[table]??[]};},
 };}};
}
const line=(id,variant,quantity)=>({id,product_id:'p1',variant_id:variant,physical_multiplier:quantity,position:0});
test('one exactly matching active single presentation is derived from canonical catalog',async()=>{
 const source=[{id:'map1',product_id:'p1',variant_id:'v1',physical_multiplier:1000,components:[line('comp1','v1',1000)]}];
 const copy=structuredClone(source);
 const r=await attachMappingPhysicalCatalog(core(),source);
 assert.equal(r.mappings[0].commercial_presentation_id,'cp-exact');
 assert.equal(r.mappings[0].components[0].physical_identity.unit,'g');
 assert.deepEqual(source,copy,'catalog read cannot mutate canonical mapping');
});
test('inactive, mismatched, missing or ambiguous commercial identity remains without presentation',async()=>{
 const mappings=[
   {id:'inactive',product_id:'p1',variant_id:'v2',physical_multiplier:1000,components:[]},
   {id:'missing',product_id:'p1',variant_id:'v1',physical_multiplier:4000,components:[]},
   {id:'composite',product_id:'p1',variant_id:'v1',physical_multiplier:1000,components:[line('c1','v1',1000),line('c2','v2',1000)]},
 ];
 const result=await attachMappingPhysicalCatalog(core(),mappings);
 assert.ok(result.mappings.every(m=>!('commercial_presentation_id' in m)));
 const ambiguous=await attachMappingPhysicalCatalog(core([...cp,{...cp[0],id:'cp-alias'}]),[mappings[1],{id:'alias',product_id:'p1',variant_id:'v1',physical_multiplier:1000,components:[]}]);
 assert.ok(!('commercial_presentation_id' in ambiguous.mappings[1]));
});
test('catalog read failure fails whole batch closed without pretending unique match',async()=>{
 const r=await attachMappingPhysicalCatalog(core(cp,true),[{id:'map1',product_id:'p1',variant_id:'v1',physical_multiplier:1000,components:[]}]);
 assert.deepEqual(r,{error:'intake_physical_catalog_unavailable'});
});
