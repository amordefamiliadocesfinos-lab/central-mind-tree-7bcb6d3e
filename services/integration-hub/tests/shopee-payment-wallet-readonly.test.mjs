import test from 'node:test';
import assert from 'node:assert/strict';
import {walletDateRange,parseWalletJson,readShopeeWalletEvidence} from '../src/shopee-payment-wallet-readonly.mjs';
const account='00000000-0000-4000-8000-000000000001';
const from='2026-12-11',to='2026-12-12';
const range=walletDateRange(from,to);
const id='900719925474099399'; // fictitious, larger than JS safe integer
const make=(rows,more=false)=>new Response('{"error":"","request_id":"example","response":{"more":'+more+',"transaction_list":['+rows.join(',')+']}}');
const row=(code,tx,amount,at,extra='')=>'{"transaction_type":"'+code+'","transaction_id":'+tx+',"status":"COMPLETED","amount":'+amount+',"current_balance":0,"create_time":'+at+extra+'}';
const base={partnerId:31,partnerKey:'fixture-key',accessToken:'fixture-token',shopId:42,channelAccountId:account,from,to};
test('preserves large numeric withdrawal identities, pairs lifecycle and reads paginated local wallet without sensitive fields',async()=>{
 assert.equal(parseWalletJson('{"withdrawal_id":'+id+'}').withdrawal_id,id);
 assert.ok(walletDateRange('2026-12-01','2026-12-15'));assert.equal(walletDateRange('2026-12-01','2026-12-16'),null);
 const calls=[];const results=[
  make([row('101',101,61.88,range.fromTime+5,',"order_sn":"ORDER123","buyer_name":"private-name"'),row('201',102,-123.76,range.fromTime+10,',"withdrawal_id":'+id)],true),
  make([row('202',103,123.76,range.toTime-10,',"withdrawal_id":'+id)])
 ];
 const r=await readShopeeWalletEvidence({...base,fetchImpl:async(url,init)=>{calls.push(url.searchParams.get('page_no'));assert.equal(url.origin,'https://partner.shopeemobile.com');assert.equal(url.pathname,'/api/v2/payment/get_wallet_transaction_list');assert.equal(url.searchParams.get('create_time_from'),String(range.fromTime));assert.equal(url.searchParams.get('create_time_to'),String(range.toTime));assert.equal(init.method,'GET');return results.shift();}});
 assert.deepEqual(calls,['0','1']);assert.equal(r.status,'wallet_observed_readonly');assert.equal(r.transactions.length,3);assert.equal(r.withdrawals[0].withdrawalId,id);assert.equal(r.withdrawals[0].status,'observed_completed');assert.equal(r.withdrawals[0].amountCents,12376);assert.equal(r.withdrawals[0].bankDestinationVerified,false);assert.equal(r.withdrawals[0].membershipVerified,false);assert.equal(r.eligibleForBankWrite,false);assert.ok(!JSON.stringify(r).includes('private-name'));
});
test('does not report duplicate pages or reject cancellation as a completed withdrawal',async()=>{
 const duplicate=row('201',102,-123.76,range.fromTime+10,',"withdrawal_id":'+id);
 const r=await readShopeeWalletEvidence({...base,fetchImpl:async()=>make([duplicate],true)});
 assert.equal(r.status,'unavailable');
 const cancelled=await readShopeeWalletEvidence({...base,fetchImpl:async()=>make([duplicate,row('203',104,123.76,range.toTime-5,',"withdrawal_id":'+id)])});
 assert.equal(cancelled.withdrawals[0].status,'cancelled');
});

test('reports bounded diagnostic reason without raw provider data',async()=>{
 const rejected=await readShopeeWalletEvidence({...base,fetchImpl:async()=>Response.json({error:'private error with confidential context',message:'private data'})});
 assert.deepEqual(rejected,{status:'unavailable',reason:'provider_rejected'});
 const malformed=await readShopeeWalletEvidence({...base,fetchImpl:async()=>make(['{}'])});
 assert.deepEqual(malformed,{status:'unavailable',reason:'row_invalid'});
 const excessive=await readShopeeWalletEvidence({...base,fetchImpl:async url=>{const n=Number(url.searchParams.get('page_no'));return make([row('OTHER',n+100,1,range.fromTime+10)],true);}});
 assert.deepEqual(excessive,{status:'unavailable',reason:'page_limit'});
});

test('accepts identical paginated replay without counting income or withdrawal twice',async()=>{
 const income=row('101',101,61.88,range.fromTime+5,',"order_sn":"ORDER123"');
 const withdrawal=row('201',102,-123.76,range.fromTime+10,',"withdrawal_id":'+id);
 const completion=row('202',103,123.76,range.toTime-10,',"withdrawal_id":'+id);
 const calls=[],pages=[make([income,withdrawal],true),make([income,withdrawal],true),make([withdrawal,completion])];
 const r=await readShopeeWalletEvidence({...base,fetchImpl:async url=>{calls.push(url.searchParams.get('page_no'));return pages.shift();}});
 assert.deepEqual(calls,['0','1','2']);assert.equal(r.status,'wallet_observed_readonly');assert.equal(r.transactions.length,3);
 assert.equal(r.transactions.filter(x=>x.kind==='order_income').reduce((n,x)=>n+x.amountCents,0),6188);
 assert.equal(r.withdrawals.length,1);assert.equal(r.withdrawals[0].status,'observed_completed');assert.equal(r.eligibleForBankWrite,false);
});
test('same movement identity with changed financial observation remains unavailable',async()=>{
 const original=row('101',101,61.88,range.fromTime+5,',"order_sn":"ORDER123"');
 for(const inconsistent of [
  row('101',101,61.89,range.fromTime+5,',"order_sn":"ORDER123"'),
  row('101',101,61.88,range.fromTime+5,',"order_sn":"ORDER999"'),
  row('101',101,61.88,range.fromTime+6,',"order_sn":"ORDER123"')
 ]){
  const pages=[make([original],true),make([inconsistent])];
  assert.deepEqual(await readShopeeWalletEvidence({...base,fetchImpl:async()=>pages.shift()}),{status:'unavailable',reason:'duplicate_transaction'});
 }
});
