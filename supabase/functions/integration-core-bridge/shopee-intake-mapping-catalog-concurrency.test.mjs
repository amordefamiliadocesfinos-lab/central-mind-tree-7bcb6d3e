import test from 'node:test';
import assert from 'node:assert/strict';
import {readShopeeScopedMappingCatalog} from './shopee-intake-mapping-catalog.mjs';

function fixture(fail=false) {
 const mappings=Array.from({length:432},(_,i)=>({id:String(i).padStart(4,'0'),channel_account_id:'account'}));
 let active=0,peak=0;
 const core={from(table){
  let legacy=false,ids=[];
  const q={select:()=>q,eq:()=>q,is:()=>{legacy=true;return q;},order:()=>q,in:(_,v)=>{ids=v;return q;},
   async range(a,b){
    if(table==='marketplace_product_mappings')return {data:legacy?[]:mappings.slice(a,b+1)};
    active++;peak=Math.max(peak,active);
    await Promise.resolve();active--;
    if(fail&&ids.includes('0080'))return {error:true};
    return {data:ids.map(id=>({id:'c'+id,mapping_id:id,position:1})).slice(a,b+1)};
   }};return q;
 }};
 return {core,mappings,peak:()=>peak};
}
test('complete deterministic catalog with at most four concurrent component batches',async()=>{
 const f=fixture();const r=await readShopeeScopedMappingCatalog(f.core,'account','shop');
 assert.equal(r.mappings.length,432);
 assert.deepEqual(r.mappings.map(m=>m.id),f.mappings.map(m=>m.id));
 assert.ok(r.mappings.every(m=>m.components.length===1&&m.components[0].mapping_id===m.id));
 assert.equal(f.peak(),4);
});
test('component failure never returns a partial catalog',async()=>{
 const f=fixture(true);assert.deepEqual(await readShopeeScopedMappingCatalog(f.core,'account','shop'),{error:'intake_mapping_component_read_failed'});
});
