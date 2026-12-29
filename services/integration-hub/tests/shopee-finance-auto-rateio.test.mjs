import assert from 'node:assert/strict';
import {autoCandidates,createShopeeFinanceAutoRateio,summarizeNonAutomaticCreditReview} from '../src/shopee-finance-auto-rateio.mjs';
import {validateFinanceAutoPayload,executeFinanceAutoAction} from '../../../supabase/functions/integration-core-bridge/finance-rc01-auto.mjs';
const shop='8a8ad166-0317-4597-8be6-e43fb46b4d1b',bank='5e7576dc-9e91-4de9-8d1d-23020a381353';
const orderId='90000000-0000-4000-8000-000000000009',entry='80000000-0000-4000-8000-000000000009',creditId='70000000-0000-4000-8000-000000000009';
const from='2026-12-15',to='2026-12-29',time='2026-12-29T19:00:00Z',payout='263609816436446999';
const ev=(transactionId,kind,amountCents,balanceCents,createdAt,x={})=>({transactionId,kind,amountCents,balanceCents,createdAt,status:'COMPLETED',walletType:'local',...x});
const w={withdrawalId:payout,status:'observed_completed',amountCents:1234,createdAt:'2026-12-28T12:00:00Z',completedAt:'2026-12-29T12:00:00Z'};
const base={status:'wallet_observed_readonly',channelAccountId:shop,shopId:531736366,from,to,observedAt:time,eligibleForBankWrite:false,withdrawals:[w],transactions:[ev('1','order_income',1234,1234,'2026-12-27T12:00:00Z',{orderSn:'ORDER-NEW'}),ev('2','withdrawal_created',-1234,0,w.createdAt,{withdrawalId:payout}),ev('3','withdrawal_completed',0,0,w.completedAt,{withdrawalId:payout})]};
const credit={id:creditId,bank_id:bank,date:'2026-12-28',cents:1234,eligible:true};
const order={entry_id:entry,id:orderId,order_number:'ORDER-NEW',channel:'shopee',channel_account_id:shop,forecast_cents:2000,total_value:20};
const scope={status:'ready',shop_id:shop,bank_id:bank,external_identifier:'531736366',credits:[credit],receipts:[order],previous:[]};
const candidate=(o=base,s=scope)=>autoCandidates(o,s,shop,from,to)[0].reason;
assert.equal(candidate(),'eligible_for_server_escrow_check');
assert.equal(candidate(base,{...scope,credits:[credit,{...credit,id:'other'}]}),'bank_credit_not_unique_or_not_eligible');
assert.equal(candidate(base,{...scope,receipts:[]}),'order_or_receipt_requires_review');
assert.equal(candidate(base,{...scope,previous:[{payout,source:creditId}]}),'already_processed');
assert.equal(candidate({...base,withdrawals:[w,{...w,withdrawalId:'263609816436446998',status:'created'}]}),'bank_credit_not_unique_or_not_eligible');
assert.equal(candidate({...base,transactions:base.transactions.map(e=>e.transactionId==='1'?{...e,balanceCents:1235}:e)}),'wallet_composition_requires_review');
const env={SHOPEE_FINANCE_AUTO_ENABLED:'true',SHOPEE_FINANCE_EVIDENCE_ACCOUNTS:shop,SHOPEE_LIVE_PARTNER_ID:'2047685',SHOPEE_LIVE_TOKEN_ENCRYPTION_KEY:'fake',SHOPEE_LIVE_PARTNER_KEY:'fake'};
const applied=[];
let escrow=12.34, mismatch=false;
const callCore=async({action,data})=>{
 const payload={action,...data};assert.ok(validateFinanceAutoPayload(payload));
 if(action.endsWith('.scope'))return {ok:true,payload:{scope}};
 if(action.endsWith('.apply')){applied.push(data);return {ok:true,payload:{group_id:entry,allocated:12.34,residual:0}};}
 return {ok:true,payload:{recorded:true}};
};
const run=createShopeeFinanceAutoRateio({getEnv:k=>env[k],now:()=>Date.parse(time),callCore,readConnection:async()=>({ok:true,payload:{shop_id:531736366,channel_account_id:shop,partner_id:2047685,access_token_expires_at:'2026-12-29T23:00:00Z',access_token_ciphertext:'fake'}}),decryptToken:async()=> 'fake',readWallet:async()=>base,readEscrow:async()=>({status:'observed_platform_escrow',shopId:531736366,channelAccountId:shop,orderSn:'ORDER-NEW',sourceEndpoint:'/api/v2/payment/get_escrow_detail',observedAt:time,observedEscrowAmount:escrow,amounts:{escrow_amount:escrow}}),logger:()=>{}});
const first=await run();assert.equal(first.applied,1);assert.equal(applied.length,1);assert.equal(applied[0].p_items[0].net_cents,1234);
assert.equal(applied[0].p_evidence.method,'server_verified_live_wallet_escrow');
escrow=12.33;const second=await run();assert.equal(second.applied,0);assert.equal(second.review,1);assert.equal(applied.length,1);
assert.equal(validateFinanceAutoPayload({action:'shopee.finance.auto.apply',...applied[0],p_evidence:{method:'owner_confirmed_live_wallet_escrow'}}),false);
const denied=await executeFinanceAutoAction({rpc:()=>{throw Error('must not invoke')}},{action:'shopee.finance.auto.apply'});assert.equal(denied.status,400);
console.log('PASS: server-only wallet/escrow matching, exact cents, duplicate/competing credit, absent orders, reversed/replayed groups, wrong escrow and restricted signed bridge.');

// Pre-activation credits: the same wallet can support read-only recovery
// diagnostics, but no automatic ledger write is permitted.
const historicalScope={...scope,credits:[{...credit,eligible:false}],receipts:[]};
const previousHistorical=summarizeNonAutomaticCreditReview(base,{...historicalScope,previous:[{payout,source:creditId}]},shop,from,to);
assert.equal(previousHistorical.existingPayoutGroups,1);
assert.equal(previousHistorical.writeAuthorized,false);
const historicalReports=[];
let historicalEscrowReads=0;
const runHistorical=createShopeeFinanceAutoRateio({
 getEnv:k=>env[k],now:()=>Date.parse(time),
 callCore:async({action,data})=>{
  if(action.endsWith('.scope'))return {ok:true,payload:{scope:historicalScope}};
  if(action.endsWith('.report')){historicalReports.push(data);return {ok:true,payload:{recorded:true}};}
  throw Error('historical credit must never trigger automatic allocation');
 },
 readConnection:async()=>({ok:true,payload:{shop_id:531736366,channel_account_id:shop,partner_id:2047685,access_token_expires_at:'2026-12-29T23:00:00Z',access_token_ciphertext:'fake'}}),
 decryptToken:async()=> 'fake',readWallet:async()=>base,
 readEscrow:async()=>{historicalEscrowReads++;throw Error('historical escrow must not be called by auto-writer');},
 logger:()=>{},
});
const historic=await runHistorical();
assert.equal(historic.applied,0);
assert.equal(historic.nonEligibleCredits,1);
assert.equal(historic.nonEligiblePayoutMatches,1);
assert.equal(historicalEscrowReads,0);
assert.equal(historicalReports.length,1);
assert.equal(historicalReports[0].status,'requires_review');
assert.deepEqual(historicalReports[0].summary.nonAutomaticCredits,{
 nonEligibleBankCredits:1,uniquelyMatchedPayouts:1,walletCompositionCandidates:1,
 unmatchedBankCredits:0,existingPayoutGroups:0,writeAuthorized:false,
});
console.log('PASS: pre-activation bank credit is inspected and reported without touching escrow or ledger; prior group preserved.');
