import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyPersonalEntry} from './personalClassification.ts';
test('classification sends only scoped category change and keeps SDK receiver',async()=>{
 const client={rpc(name:string,args:Record<string,unknown>){assert.equal(this,client);assert.equal(name,'fin_mc_personal_classify_entry_v1');assert.deepEqual(args,{p_context:'ctx',p_entry:'entry',p_expected_category:null,p_category:'category'});return Promise.resolve({data:{context_id:'ctx',entry_id:'entry',category_id:'category',changed:true},error:null});}};
 assert.deepEqual(await classifyPersonalEntry(client,'ctx','entry',null,'category'),{changed:true});
});
test('rejects incorrect context, entry, category or response',async()=>{
 for(const data of [{context_id:'other',entry_id:'entry',category_id:null,changed:true},{context_id:'ctx',entry_id:'other',category_id:null,changed:true},{context_id:'ctx',entry_id:'entry',category_id:'other',changed:true},{context_id:'ctx',entry_id:'entry',category_id:null}])await assert.rejects(classifyPersonalEntry({rpc:async()=>({data,error:null})},'ctx','entry','old',null));
});
test('accepts idempotent category removal and propagates conflicts',async()=>{
 assert.deepEqual(await classifyPersonalEntry({rpc:async()=>({data:{context_id:'ctx',entry_id:'entry',category_id:null,changed:false},error:null})},'ctx','entry','old',null),{changed:false});
 await assert.rejects(classifyPersonalEntry({rpc:async()=>({data:null,error:Error('conflict')})},'ctx','entry','old',null),/conflict/);
});
