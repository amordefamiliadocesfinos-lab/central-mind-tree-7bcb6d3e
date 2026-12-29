// FIN-RC01-D. Scheduled, server-side source verification. No caller supplied financial data.
import {callCoreBridgeAction,readLiveShopeeOauthConnection} from './core-bridge.mjs';
import {decryptShopeeToken} from './shopee-token-crypto.mjs';
import {readShopeeWalletEvidence} from './shopee-payment-wallet-readonly.mjs';
import {readShopeeEscrowEvidence} from './shopee-payment-escrow-readonly.mjs';
import {projectShopeeEscrowToOrder} from './shopee-escrow-order-contract.mjs';
import {proposeWalletComposition} from './shopee-wallet-composition.mjs';

const SHOPS=Object.freeze(['f81cb160-badf-4382-863e-b8fd78bdfe7a','8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892','d26c7a30-aa4a-4441-8012-600d70453689']);
const day=v=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(v));
const integer=v=>typeof v==='number'&&Number.isSafeInteger(v);
const sn=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{6,64}$/.test(v);
const id=v=>typeof v==='string'&&/^\d{8,40}$/.test(v);
const amount=v=>integer(v)&&v>0;
const numberId=v=>/^\d+$/.test(String(v??''))&&Number.isSafeInteger(Number(v))&&Number(v)>0?Number(v):null;
const inc=(m,k)=>m.set(k,(m.get(k)??0)+1);

// Every completed payout and competing incomplete payout participates in
// ambiguity detection, including previously settled payouts and credits.
export function autoCandidates(observation,scope,shop,from,to){
 if(observation?.status!=='wallet_observed_readonly'||observation.eligibleForBankWrite!==false||
 observation.channelAccountId!==shop||observation.from!==from||observation.to!==to||
 !Array.isArray(observation.transactions)||!Array.isArray(observation.withdrawals)||
 !Array.isArray(scope.credits)||!Array.isArray(scope.receipts)||!Array.isArray(scope.previous))return null;
 const valid=observation.withdrawals.filter(w=>w.status==='observed_completed'&&id(w.withdrawalId)&&w.createdAt&&w.completedAt&&amount(w.amountCents));
 if(new Set(observation.withdrawals.map(w=>w.withdrawalId)).size!==observation.withdrawals.length||
 new Set(scope.credits.map(c=>c.id)).size!==scope.credits.length)return null;
 const rows=valid.map(w=>{
  const created=day(w.createdAt),completed=day(w.completedAt);
  return {payout:w.withdrawalId,created,completed,cents:w.amountCents,
   banks:scope.credits.filter(c=>c.cents===w.amountCents&&c.date>=created&&c.date<=completed),
   proposal:proposeWalletComposition({code:w.withdrawalId,created,completed,amount:(w.amountCents/100).toFixed(2),observation,withdrawal:w},shop)};
 });
 const countCredit=new Map(),countOrder=new Map();
 for(const r of rows){for(const c of r.banks)inc(countCredit,c.id);for(const o of r.proposal.orders)inc(countOrder,o.orderSn);}
 return rows.map(r=>{
  const previous=scope.previous.some(p=>p.payout===r.payout||r.banks.some(c=>c.id===p.source));
  const credit=r.banks.length===1?r.banks[0]:null;
  const competing=credit&&observation.withdrawals.some(w=>w.status!=='observed_completed'&&w.status!=='cancelled'&&w.amountCents===credit.cents&&(!w.createdAt||day(w.createdAt)<=credit.date)&&(!w.completedAt||day(w.completedAt)>=credit.date));
  if(previous)return {...r,reason:'already_processed'};
  if(!credit||!credit.eligible||credit.bank_id!==scope.bank_id||countCredit.get(credit.id)!==1||competing)return {...r,reason:'bank_credit_not_unique_or_not_eligible'};
  if(r.proposal.status!=='balance_chain_candidate'||r.proposal.orders.some(o=>countOrder.get(o.orderSn)!==1))return {...r,reason:'wallet_composition_requires_review'};
  // Only completely resolved new receivable groups are automatic. Mixed
  // historical, unlocated, partially paid, or unidentified groups stay manual.
  if(!r.proposal.orders.length||r.proposal.orders.length>100)return {...r,reason:'order_count_requires_review'};
  const items=[];
  for(const o of r.proposal.orders){
   const matches=scope.receipts.filter(e=>e.order_number===o.orderSn&&e.channel_account_id===shop&&e.channel==='shopee');
   if(matches.length!==1||!sn(o.orderSn)||!amount(o.amountCents)||!amount(matches[0].forecast_cents)||matches[0].forecast_cents<o.amountCents)return {...r,reason:'order_or_receipt_requires_review'};
   items.push({order:matches[0],net:o.amountCents});
  }
  if(items.reduce((n,i)=>n+i.net,0)!==r.cents)return {...r,reason:'wallet_composition_requires_review'};
  return {...r,reason:'eligible_for_server_escrow_check',credit,items};
 });
}

// Read-only assessment of credits that the automatic ledger gate explicitly
// excludes (including pre-activation credits). This never authorizes a write:
// historical composition still needs a fresh official escrow check and the
// existing owner-confirmation contract.
export function summarizeNonAutomaticCreditReview(observation,scope,shop,from,to){
 const rows=autoCandidates(observation,scope,shop,from,to);
 if(!rows)return null;
 const credits=scope.credits.filter(c=>c.eligible===false&&c.bank_id===scope.bank_id);
 const ids=new Set(credits.map(c=>c.id));
 const matching=rows.filter(r=>r.banks.length===1&&ids.has(r.banks[0].id));
 const unique=matching.filter(r=>rows.filter(x=>x.banks.some(c=>c.id===r.banks[0].id)).length===1);
 const matchedIds=new Set(unique.map(r=>r.banks[0].id));
 return {
  nonEligibleBankCredits:credits.length,
  uniquelyMatchedPayouts:unique.length,
  walletCompositionCandidates:unique.filter(r=>r.proposal.status==='balance_chain_candidate'&&r.proposal.orders.length>0).length,
  unmatchedBankCredits:credits.length-matchedIds.size,
  existingPayoutGroups:scope.previous.length,
  writeAuthorized:false,
 };
}

export function createShopeeFinanceAutoRateio({
 getEnv=k=>process.env[k],now=Date.now,callCore=callCoreBridgeAction,
 readConnection=readLiveShopeeOauthConnection,decryptToken=decryptShopeeToken,
 readWallet=readShopeeWalletEvidence,readEscrow=readShopeeEscrowEvidence,
 logger=console.info,
}={}){
 return async function run(){
  if(getEnv('SHOPEE_FINANCE_AUTO_ENABLED')!=='true')return {ok:false,status:'disabled'};
  const timestamp=now(),to=day(timestamp),from=day(timestamp-14*86400000);
  const allowed=new Set((getEnv('SHOPEE_FINANCE_EVIDENCE_ACCOUNTS')??'').split(',').map(x=>x.trim()));
  const stats={shops:0,applied:0,review:0,unavailable:0,disabled:0,nonEligibleCredits:0,nonEligiblePayoutMatches:0};
  const signal=AbortSignal.timeout(115000);
  for(const shop of SHOPS){
   if(!allowed.has(shop)){stats.disabled++;continue;}
   const summary={applied:0,review:0,already:0,reasons:{}};
   let status='idle',scopeReady=false;
   const review=reason=>{summary.review++;summary.reasons[reason]=(summary.reasons[reason]??0)+1;};
   const core=(action,data,timeoutMs=10000)=>callCore({action,data,timeoutMs});
   try{
    signal.throwIfAborted();
    const scoped=await core('shopee.finance.auto.scope',{channel_account_id:shop,from,to});
    if(!scoped?.ok)throw Error('scope_unavailable');
    const scope=scoped.payload?.scope;
    if(scope?.status==='disabled'||scope?.status==='bank_mapping_required'){stats.disabled++;continue;}
    if(scope?.status!=='ready'||scope.shop_id!==shop||!Array.isArray(scope.credits)||!Array.isArray(scope.receipts))throw Error('scope_unavailable');
    stats.shops++;scopeReady=true;
    // Pre-activation credits may be inspected but NEVER auto-applied.
    const hasNonEligibleCredits=scope.credits.some(c=>c.eligible===false&&c.bank_id===scope.bank_id);
    if(!scope.credits.some(c=>c.eligible)&&!hasNonEligibleCredits)continue;
    if(!scope.receipts.length&&!hasNonEligibleCredits)continue;
    const connection=await readConnection({channel_account_id:shop},{timeoutMs:4000});
    const record=connection?.payload;
    const shopId=numberId(record?.shop_id),partnerId=numberId(getEnv('SHOPEE_LIVE_PARTNER_ID'));
    if(!connection?.ok||!shopId||!partnerId||numberId(record.partner_id)!==partnerId||
    (record.channel_account_id!=null&&record.channel_account_id!==shop)||(scope.external_identifier!=null&&numberId(scope.external_identifier)!==shopId)||
    !(Date.parse(record.access_token_expires_at??'')>now()+120000))throw Error('credentials_unavailable');
    const secret=getEnv('SHOPEE_LIVE_TOKEN_ENCRYPTION_KEY'),partnerKey=getEnv('SHOPEE_LIVE_PARTNER_KEY');
    if(!secret||!partnerKey)throw Error('credentials_unavailable');
    const accessToken=await decryptToken(record.access_token_ciphertext,secret);
    const credentials={channelAccountId:shop,shopId,partnerId,partnerKey,accessToken};
    const wallet=await readWallet({...credentials,from,to,signal});
    if(wallet?.shopId!==shopId||!Number.isFinite(Date.parse(wallet.observedAt)))throw Error('wallet_unavailable');
    const candidates=autoCandidates(wallet,scope,shop,from,to);
    if(!candidates)throw Error('wallet_unavailable');
    const nonAutomatic=summarizeNonAutomaticCreditReview(wallet,scope,shop,from,to);
    if(nonAutomatic){
     summary.nonAutomaticCredits=nonAutomatic;
     stats.nonEligibleCredits+=nonAutomatic.nonEligibleBankCredits;
     stats.nonEligiblePayoutMatches+=nonAutomatic.uniquelyMatchedPayouts;
    }
    for(const row of candidates){
     signal.throwIfAborted();
     if(row.reason==='already_processed'){summary.already++;continue;}
     if(row.reason!=='eligible_for_server_escrow_check'){review(row.reason);continue;}
     // Bound the work per recurrence; never partially finalize a payout.
     if(summary.applied>=3){review('next_cycle');continue;}
     const p_items=[],accounting=[];
     let mismatch=false;
     for(const {order,net} of row.items){
      signal.throwIfAborted();
      const evidence=await readEscrow({...credentials,orderSn:order.order_number,observedAt:new Date(now()).toISOString(),fetchImpl:(url,init)=>fetch(url,{...init,signal,redirect:'error'})});
      const projected=projectShopeeEscrowToOrder({order,evidence,expectedChannelAccountId:shop,expectedShopId:shopId});
      if(projected.status!=='escrow_observed_not_settled'||projected.platformEscrowCents!==net||projected.commercialGrossCents!==order.forecast_cents){mismatch=true;break;}
      p_items.push({entry_id:order.entry_id,order_sn:order.order_number,forecast_cents:order.forecast_cents,net_cents:net,escrow_cents:projected.platformEscrowCents,gross_basis_cents:projected.commercialGrossCents,escrow_observed_at:projected.observedAt});
      accounting.push({orderSn:order.order_number,values:projected.accountingObservationsCents,requestId:projected.requestId});
     }
     if(mismatch){review('escrow_requires_review');continue;}
     const data={p_shop:shop,p_source:row.credit.id,p_payout:row.payout,p_created:row.created,p_completed:row.completed,
       p_composition:row.proposal.orders.map(o=>({order_sn:o.orderSn,net_cents:o.amountCents})),p_items,
       p_evidence:{method:'server_verified_live_wallet_escrow',walletObservedAt:wallet.observedAt,providerShopId:shopId,accounting}};
     if(Buffer.byteLength(JSON.stringify(data))>62000||Buffer.byteLength(JSON.stringify(data.p_evidence))>24000){review('evidence_limit');continue;}
     const result=await core('shopee.finance.auto.apply',data,15000);
     if(!result?.ok||!result.payload?.group_id||Math.round(Number(result.payload.allocated)*100)!==row.cents||Number(result.payload.residual)!==0){review('ledger_requires_review');continue;}
     summary.applied++;
    }
    // Unmatched pre-activation credits must remain visible as exceptions,
    // even if no completed payout was found in the 14-day wallet window.
    if(nonAutomatic?.unmatchedBankCredits>0&&summary.review===0)review('non_automatic_credit_requires_review');
    status=summary.review?'requires_review':'ok';
   }catch(error){status='unavailable';stats.unavailable++;summary.reasons.source_unavailable=1;}
   finally{
    if(scopeReady||status!=='idle'||summary.applied||summary.review||summary.already){
     try{await core('shopee.finance.auto.report',{channel_account_id:shop,status,summary});}catch{}
    }
    stats.applied+=summary.applied;stats.review+=summary.review;
   }
  }
  try{logger(JSON.stringify({event:'shopee_finance_auto_rateio',...stats}));}catch{}
  return {ok:stats.unavailable===0,status:stats.unavailable?'unavailable':'ok',...stats};
 };
}
