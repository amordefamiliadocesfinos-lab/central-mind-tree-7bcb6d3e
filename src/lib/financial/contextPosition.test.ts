import test from 'node:test';
import assert from 'node:assert/strict';
import {loadContextPosition,type ScopedAccount,type ScopedEntry,type ContextPositionSource} from './contextPosition.ts';
import {strategicPosition} from './strategicPosition.ts';
import {projectCashResilience} from './cashProjection.ts';
const business='10000000-0000-4000-8000-000000000001', family='10000000-0000-4000-8000-000000000002', today='2026-12-14';
const accounts:ScopedAccount[]=[{id:'b',context_id:business,type:'banco',current_balance:100,is_active:true},{id:'f',context_id:family,type:'banco',current_balance:200,is_active:true},{id:'card',context_id:family,type:'cartao',current_balance:-500,is_active:true}];
const entries:ScopedEntry[]=[{id:'e',context_id:business,type:'pagar',value:30,value_paid:0,due_date:today,account_id:'b',lifecycle_status:'active'},{id:'f1',context_id:family,type:'pagar',value:50,value_paid:10,due_date:today,account_id:'f',lifecycle_status:'active'},{id:'f2',context_id:family,type:'receber',value:15,value_paid:0,due_date:today,account_id:null,lifecycle_status:'active'}];
function source(a=accounts,e=entries):ContextPositionSource{return {
 authorize:async(id)=>id===business||id===family,
 accounts:async(id,from,to)=>{const rows=a.filter(x=>x.context_id===id);return {data:rows.slice(from,to+1),count:rows.length,error:null}},
 entries:async(id,from,to)=>{const rows=e.filter(x=>x.context_id===id);return {data:rows.slice(from,to+1),count:rows.length,error:null}}
}}
test('both contexts reuse exactly the existing position and projection engines',async()=>{
 for(const id of [business,family]){
  const got=await loadContextPosition(id,source(),today);
  const a=accounts.filter(x=>x.context_id===id),e=entries.filter(x=>x.context_id===id);
  assert.deepEqual(got.position,strategicPosition(a,e,today));assert.deepEqual(got.projection,projectCashResilience(a,e,today));
 }
 const b=await loadContextPosition(business,source(),today),f=await loadContextPosition(family,source(),today);
 assert.equal(b.position.cash,100);assert.equal(f.position.cash,200);assert.equal(f.position.card,-500);assert.equal(f.position.payable,40);assert.equal(f.position.receivable,15);
});
test('fails closed on mixed data, missing context, cross-account or cancelled entry',async()=>{
 await assert.rejects(()=>loadContextPosition('',source(),today),/obrigatório/);
 await assert.rejects(()=>loadContextPosition(family,{...source(),accounts:async()=>({data:accounts,count:accounts.length,error:null})},today),/fora do contexto/);
 await assert.rejects(()=>loadContextPosition(family,source(accounts,[{...entries[1],account_id:'b'}]),today),/Vínculo/);
 await assert.rejects(()=>loadContextPosition(family,source(accounts,[{...entries[1],lifecycle_status:'cancelled'}]),today),/recorte ativo/);
});
test('partial data and aborted reads do not produce a report',async()=>{
 await assert.rejects(()=>loadContextPosition(family,{...source(),entries:async()=>({data:[],count:1,error:null})},today),/incompleta/);
 const c=new AbortController();c.abort();
 await assert.rejects(()=>loadContextPosition(family,source(),today,c.signal),/cancelada/);
});

test('an inaccessible context never becomes a zero-balance report',async()=>{
 await assert.rejects(()=>loadContextPosition(family,{...source([],[]),authorize:async()=>false},today),/não autorizado/);
 let checks=0;await assert.rejects(()=>loadContextPosition(family,{...source(),authorize:async()=>++checks===1},today),/não autorizado/);
});
