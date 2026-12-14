// Bounded batching of the existing D11 round. No identity or receipt is reused.
// Candidate only: the caller must explicitly enable this path after runtime/quota verification.
// The 53s admission envelope targets the existing 60s scheduler cadence.
// The deployed HTTP timeout is 300s and scheduler attempt deadline 90s.
// This is an admission envelope, not a hard cancellation of in-flight writes.
// Existing round and transport timeouts remain authoritative; no Promise.race against a writer.
const MAX_ROUNDS=2, ENVELOPE_MS=53000, FINISH_RESERVE_MS=5000, MIN_START_MS=35000;
const safeContinuation=new Set([
 'd11_discovery_checkpointed','d11_intake_written','external_order_terminal',
 'ship_order_api_acknowledged_not_collected','document_task_created_check_later',
 'document_processing','label_attached','already_available','d11_oauth_refreshed'
]);
const count=v=>v===0||v===1?v:null;
const sum=(a,b)=>a===null||b===null?null:a+b;
const noLease=new Set(['d11_no_admitted_account','d11_cycle_disabled','d11_competing_writer_enabled','d11_round_account_refused','d11_round_disabled','d11_round_budget_exhausted']);
const uncertain=r=>r?.reconciliationRequired===true||r?.leaseReleased===false||
 (r?.leaseReleased!==true&&!noLease.has(r?.code));
const failure=()=>({ok:false,code:'d11_cycle_unconfirmed',ordersWritten:null,effects:null,
 reconciliationRequired:true,physicalHandoffConfirmed:false});
// Shared policy for real admission and single-round shadow diagnostics.
// Never classify a generic HTTP 409, stale lease or unknown effect as safe.
export function assessD11Continuation(r,remainingMs){
 if(!Number.isFinite(remainingMs)||remainingMs<MIN_START_MS)return 'budget';
 if(uncertain(r)||count(r?.ordersWritten)===null||count(r?.effects)===null)return 'unconfirmed';
 if(r?.leaseReleased!==true)return 'no_released_lease';
 if(r.ok!==true||!safeContinuation.has(r.code))return 'result_not_admitted';
 return 'eligible';
}
// Observation only: no extra selection, no lease, no network calls.
// Fixed labels and bounded numeric counters, no order identifiers or payload.
export function createD11SingleRoundObserver({roundOnce,now=Date.now,log=entry=>console.info(JSON.stringify(entry))}={}){
 if(typeof roundOnce!=='function')throw TypeError('roundOnce required');
 return async function observe(){
  const started=now();
  const r=await roundOnce();
  const elapsed=now()-started;
  const valid=Number.isFinite(elapsed)&&elapsed>=0;
  const remaining=valid?ENVELOPE_MS-FINISH_RESERVE_MS-elapsed:NaN;
  try{log({event:'d11_microcycle_admission',mode:'shadow',rounds:1,
   elapsed_ms:valid?Math.floor(elapsed):null,remaining_ms:valid?Math.max(0,Math.floor(remaining)):null,
   continuation:assessD11Continuation(r,remaining),
   orders_written:count(r?.ordersWritten),effects:count(r?.effects)});}catch{/* observation cannot affect operation */}
  return r;
 };
}
export function createD11MicrocycleDriver({roundOnce,now=Date.now,stillEnabled=()=>true}={}){
 if(typeof roundOnce!=='function')throw TypeError('roundOnce required');
 return async function run(){
  const started=now(), deadline=started+ENVELOPE_MS-FINISH_RESERVE_MS;
  let first, last, rounds=0, writes=0,effects=0;
  while(rounds<MAX_ROUNDS){
   const current=now();
   if(!Number.isFinite(current)||current<started||deadline-current<MIN_START_MS||!stillEnabled())break;
   let r;
   try{r=await roundOnce({deadline});}catch{r=failure();}
   if(!r||typeof r.code!=='string')r=failure();
   if(uncertain(r))r={...r,ok:false,reconciliationRequired:true,
    ordersWritten:r.leaseReleased===true?r.ordersWritten:null,effects:r.leaseReleased===true?r.effects:null};
   if(r.code==='d11_no_admitted_account'&&rounds>0)break;
   rounds++;
   if(!first)first=r;
   last=r;
   writes=sum(writes,count(r.ordersWritten));
   effects=sum(effects,count(r.effects));
   // Only an acknowledged release and enumerated safe result may admit another turn.
   // Do not loop on a fiscal refusal, unknown transport, stale lease, or disabled policy.
   if(writes===null||effects===null||assessD11Continuation(r,deadline-now())!=='eligible')break;
  }
  if(rounds===0)return {ok:false,code:'d11_microcycle_not_admitted',ordersWritten:0,effects:0,physicalHandoffConfirmed:false};
  if(rounds===1)return first;
  const unresolved=uncertain(last)||writes===null||effects===null;
  return {ok:last.ok===true&&!unresolved,code:unresolved?'d11_microcycle_requires_reconciliation':
   last.ok===true?'d11_microcycles_completed':'d11_microcycle_stopped',
   ordersWritten:writes,effects,rounds,queueOutcome:null,
   reconciliationRequired:unresolved,physicalHandoffConfirmed:false};
 };
}
