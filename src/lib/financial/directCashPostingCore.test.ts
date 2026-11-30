import test from 'node:test';
import assert from 'node:assert/strict';
import {executeDirectCash,type DirectCashAdapter} from './directCashPostingCore.ts';
import {manualReceiptId} from './manualShopeeReceipt.ts';

const day='2026-11-30';
const payload={id:'receipt',value:463.22,account_id:'cash',channel_account_id:'shop',notes:'manual',type:'receber'};
type Input=typeof payload;
function fake(overrides:Partial<DirectCashAdapter<Input>>={}){
 const calls:string[]=[];
 const adapter:DirectCashAdapter<Input>={
  async create(p){calls.push('create');assert.deepEqual(p,{...payload,payment_date:null});return {data:{id:payload.id},error:null};},
  async move(p){calls.push('move');assert.deepEqual(p,{entry_id:payload.id,account_id:payload.account_id,value:payload.value,movement_date:day,notes:payload.notes});return {data:{...p,id:'movement'},error:null};},
  async finish(id,date){calls.push('finish');assert.equal(id,payload.id);assert.equal(date,day);return {data:{id,value:payload.value,value_paid:payload.value,payment_date:date,account_id:payload.account_id,channel_account_id:payload.channel_account_id,is_conciliated:false},error:null};},
  ...overrides,
 };
 return {calls,adapter};
}
test('exact entry, movement and paid readback without automatic reconciliation',async()=>{
 const {calls,adapter}=fake();
 assert.deepEqual(await executeDirectCash(payload,day,adapter),{entryId:'receipt',movementId:'movement'});
 assert.deepEqual(calls,['create','move','finish']);
});
test('invalid amount, date or account stops before any writer',async()=>{
 const {calls,adapter}=fake();
 for(const p of [{value:0},{value:NaN},{value:463.221},{value:-1},{account_id:''}])await assert.rejects(executeDirectCash({...payload,...p},day,adapter));
 for(const date of ['2026-02-30','2026-13-01','30/11/2026'])await assert.rejects(executeDirectCash(payload,date,adapter));
 assert.deepEqual(calls,[]);
});
test('duplicate primary key, uncertain response or wrong entry id never creates a movement',async()=>{
 for(const reply of [{data:null,error:{code:'23505'}},{data:null,error:null},{data:{id:'other'},error:null}]){
  const {calls,adapter}=fake();
  adapter.create=async()=>{calls.push('create');return reply;};
  await assert.rejects(executeDirectCash(payload,day,adapter),/obrigação não confirmada.*receipt/);
  assert.deepEqual(calls,['create']);
 }
});
test('movement failure or readback mismatch stops before marking payment',async()=>{
 const valid={id:'movement',entry_id:'receipt',account_id:'cash',value:463.22,movement_date:day};
 for(const reply of [{data:null,error:'network'},{data:null,error:null},...([{id:''},{entry_id:'other'},{account_id:'other'},{value:463.21},{movement_date:'2026-11-29'}].map(p=>({data:{...valid,...p},error:null})))]){
  const {calls,adapter}=fake();
  adapter.move=async()=>{calls.push('move');return reply;};
  await assert.rejects(executeDirectCash(payload,day,adapter),/movimento não confirmado.*receipt/);
  assert.deepEqual(calls,['create','move']);
 }
});
test('partial payment, changed shop, account, date, amount or conciliation never reports success',async()=>{
 const valid={id:'receipt',value:463.22,value_paid:463.22,payment_date:day,account_id:'cash',channel_account_id:'shop',is_conciliated:false};
 for(const reply of [{data:null,error:'network'},{data:null,error:null},...([{id:'other'},{value:463.21},{value_paid:100},{account_id:'other'},{payment_date:null},{channel_account_id:'other'},{channel_account_id:null},{is_conciliated:true}].map(p=>({data:{...valid,...p},error:null})))]){
  const {calls,adapter}=fake();
  adapter.finish=async()=>{calls.push('finish');return reply;};
  await assert.rejects(executeDirectCash(payload,day,adapter),/quitação não confirmada.*receipt/);
  assert.deepEqual(calls,['create','move','finish']);
 }
});
test('concurrent identical receipt attempts share one deterministic key and one simulated insert',async()=>{
 const input={shopId:'shop',date:day,amount:'463.22',accountId:'cash'};
 const key=await manualReceiptId(input);
 const otherKey=await manualReceiptId({...input,accountId:'bank',amount:'463,22'});
 assert.equal(key,otherKey);
 const seen=new Set<string>();let moves=0,finishes=0;
 const adapter:DirectCashAdapter<Input>={
  async create(p){if(seen.has(p.id))return {data:null,error:{code:'23505'}};seen.add(p.id);return {data:{id:p.id},error:null};},
  async move(p){moves++;return {data:{...p,id:'movement'},error:null};},
  async finish(id,date){finishes++;return {data:{id,value:payload.value,value_paid:payload.value,payment_date:date,account_id:'cash',channel_account_id:'shop',is_conciliated:false},error:null};},
 };
 const results=await Promise.allSettled([executeDirectCash({...payload,id:key},day,adapter),executeDirectCash({...payload,id:otherKey},day,adapter)]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(seen.size,1);assert.equal(moves,1);assert.equal(finishes,1);
});
