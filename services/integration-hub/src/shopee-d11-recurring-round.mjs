import {createDirectedDiscoveryShadow} from './shopee-directed-discovery-shadow.mjs';
// Single bounded round on the existing Core lease and queue. Reuse discovery,
// intake, protected shipping and label executors. Internal caller only.
import {createD11BridgeAdapters} from './shopee-d11-bridge-adapter.mjs';
import {createD11RecurringPreflight} from './shopee-d11-recurring-preflight.mjs';
import {createD11DiscoveryPage} from './shopee-d11-discovery-page.mjs';
import {createD11ShipExecutor} from './shopee-d11-ship-executor.mjs';
import {createD11LabelExecutor} from './shopee-d11-label-executor.mjs';
import {createD11Refresh} from './shopee-d11-refresh.mjs';
import {createD11MicrocycleDriver,createD11SingleRoundObserver} from './shopee-d11-microcycles.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const id=v=>typeof v==='string'&&UUID.test(v);
const SN=/^[A-Za-z0-9]{8,100}$/;
const legacy=new Set(['8a8ad166-0317-4597-8be6-e43fb46b4d1b','b4027369-5abf-4ac1-ab24-862334fae892']);
// Candidate cutover gate; Core still must admit the exact account/lease.
const universalAdmission=()=>process.env.SHOPEE_U03_HUB_ENABLED==='true'&&process.env.SHOPEE_U03_ADMISSION_ENABLED==='true';
const result=(ok,code,extra={})=>({ok,code,ordersWritten:0,effects:0,physicalHandoffConfirmed:false,...extra});
export function createD11RecurringRound({enabled=false,intakeCommitEnabled=false,now=Date.now,call,getEnv=k=>process.env[k],
 adapters=createD11BridgeAdapters({enabled,call}),
 preflight=createD11RecurringPreflight({enabled,intakeCommitEnabled,now,call,adapters}),
 discover=createD11DiscoveryPage({enabled,now,call,getEnv,adapters}),
 refresh=createD11Refresh({enabled,now,call,getEnv,adapters}),
 directedShadow=createDirectedDiscoveryShadow({getEnv,now,call,observe:x=>console.info(JSON.stringify(x))}),
 makeShip=createD11ShipExecutor,makeLabel=createD11LabelExecutor,
 logDiagnostic=entry=>console.info(JSON.stringify(entry))}={}){
 return async function run({accountId,discoveryTurn=false,deadline:outerDeadline=Infinity}={}){
  if(enabled!==true||getEnv('SHOPEE_D11_RECURRING_ENABLED')!=='true')return result(false,'d11_round_disabled');
  if(!id(accountId)||(!universalAdmission()&&legacy.has(accountId.toLowerCase()))||typeof discoveryTurn!=='boolean')return result(false,'d11_round_account_refused');
  const started=now();
  if(outerDeadline!==Infinity&&(!Number.isFinite(outerDeadline)||outerDeadline-started<30000))
   return result(false,'d11_round_budget_exhausted');
  let lease;
  try{lease=await adapters.acquirePreflight(accountId)}catch{return result(false,'d11_round_acquire_unconfirmed');}
  if(lease?.status!=='acquired'||lease.channel_account_id!==accountId||!id(lease.lease_id)
    ||!Number.isSafeInteger(lease.policy_revision)||lease.policy_revision<1
    ||!Number.isSafeInteger(lease.work_budget_ms)||lease.work_budget_ms<1||lease.work_budget_ms>48000
    ||!Number.isFinite(Date.parse(lease.expires_at))
    ||!(lease.candidate_order_sn===null||SN.test(lease.candidate_order_sn)))
   return result(false,'d11_round_acquire_unconfirmed');
  const scope={accountId,leaseId:lease.lease_id,revision:lease.policy_revision,orderSn:lease.candidate_order_sn};
  const deadline=Math.min(outerDeadline,started+lease.work_budget_ms,Date.parse(lease.expires_at)-1000);
  const within=()=>now()>=started&&now()<deadline;
  let writes=0,effects=0;
  let observationId;
  const diagnostic=(stage,code,effect=null)=>{
   try{logDiagnostic({event:'d11_effect_diagnostic',stage,code:typeof code==='string'&&/^[a-z][a-z0-9_]{0,99}$/.test(code)?code:'unconfirmed',
    ...(observationId?{observation_id:observationId}:{}),effect,account_id:accountId,remaining_ms:Math.max(0,Math.floor(deadline-now()))});}catch{/* Logging is never an operational dependency. */}
  };
  const finish=async(code,r,missing)=>{
   try{
    const f=await adapters.finishPreflight(scope,code,deadline-now(),missing);
    if(f?.status==='finished')return {...r,leaseReleased:true,queueOutcome:code==='d11_label_available'?'complete':code==='d11_effect_requires_review'?'blocked':'pending'};
   }catch{}
   return result(false,'d11_round_finish_unconfirmed',{ordersWritten:writes,effects,leaseReleased:false,reconciliationRequired:true,orderSn:scope.orderSn});
  };
  // OAuth rotation is a separate round under the same lease. Acknowledged
  // rotation is not an order/label effect; ambiguous rotation halts only this account.
  try{
   const a=await refresh({...scope,deadline:deadline-5000});
   if(a?.ok===true&&a.code==='d11_oauth_refreshed')
    return finish('d11_oauth_refreshed',result(true,a.code,{oauthRefreshed:true}));
   if(a?.code==='cycle_refresh_or_discovery_uncertain')
    return finish(a.code,result(false,a.code,{reconciliationRequired:true}));
   if(a?.ok!==true||a.code!=='d11_oauth_current')
    return finish('d11_oauth_refresh_not_admitted',result(false,'d11_oauth_refresh_not_admitted'));
  }catch{return finish('cycle_refresh_or_discovery_uncertain',result(false,'cycle_refresh_or_discovery_uncertain',{reconciliationRequired:true}));}
  // Discovery always gets a turn even with pending documents, through the
  // internal cadence selector. A successful checkpoint releases this lease.
  if(scope.orderSn===null||discoveryTurn){
   try{
    if(!within())return finish(scope.orderSn===null?'d11_preflight_no_candidate':'d11_preflight_budget_exhausted',result(false,'d11_round_budget_exhausted'));
    if(getEnv('SHOPEE_G655_DIRECTED_SHADOW_ENABLED')==='true'&&accountId==='d26c7a30-aa4a-4441-8012-600d70453689'&&deadline-now()>=40000){
     try{await directedShadow({...scope,deadline});}catch{/* Optional shadow never replaces discovery. */}
    }
    const d=await discover({...scope,deadline});
    if(d?.ok===true&&d.code==='d11_discovery_checkpointed'&&d.leaseReleased===true&&d.ordersWritten===0&&d.effects===0)return {...d,physicalHandoffConfirmed:false};
    if(!d||d.checkpointAttempted||d.ok===true)return result(false,'d11_discovery_checkpoint_unconfirmed',{reconciliationRequired:true,leaseReleased:false});
    return finish(scope.orderSn===null?'d11_preflight_no_candidate':'d11_preflight_unavailable',result(false,d.code??'d11_discovery_unavailable'));
   }catch{return result(false,'d11_discovery_checkpoint_unconfirmed',{reconciliationRequired:true,leaseReleased:false});}
  }
  try{
   if(!within())return finish('d11_preflight_budget_exhausted',result(false,'d11_round_budget_exhausted'));
   const p=await preflight({...scope,deadline,expectedOrderSn:scope.orderSn});
   if(p?.ok===true&&p.code==='external_order_terminal'&&p.accountId===accountId&&p.orderSn===scope.orderSn&&id(p.observationId)&&id(p.rawId)&&p.ordersWritten===0&&p.effects===0&&p.leaseReleased===true)
    return result(true,p.code,{orderSn:scope.orderSn,leaseReleased:true,queueOutcome:'complete'});
   if(p?.reconciliationRequired||p?.ordersWritten===null){
    writes=p.ordersWritten===1?1:null;
    return finish('d11_effect_requires_review',result(false,'d11_intake_requires_review',{ordersWritten:writes,reconciliationRequired:true}));
   }
   if(p?.ok===true&&p.code==='d11_intake_written'&&p.ordersWritten===1&&p.accountId===accountId
     &&p.orderSn===scope.orderSn&&id(p.orderId)&&id(p.separationId)&&id(p.observationId)&&p.effects===0&&p.effectAuthorized===false){
    writes=1;
    // Commit and dispatch are separate turns. A fresh reconciliation on the
    // next lease avoids reusing a pre-commit observation as effect authority.
    return finish('d11_intake_written',result(true,'d11_intake_written',{ordersWritten:1,orderSn:scope.orderSn,orderId:p.orderId}));
   }
   if(!within()||p?.ok!==true||p.code!=='d11_preflight_verified_existing'||p.accountId!==accountId
     ||p.orderSn!==scope.orderSn||!id(p.orderId)||!id(p.observationId)||p.ordersWritten!==0||p.effects!==0
     ||p.outcome!=='pending'||p.effectAuthorized!==false){
    diagnostic('reconciliation',within()?'d11_round_reconciliation_refused':'d11_round_budget_exhausted');
    return finish('d11_preflight_reconciliation_refused',result(false,'d11_round_reconciliation_refused'));
   }
   observationId=p.observationId;
   const pin={...scope,observationId:p.observationId};
   // Choose by the Core's current receipt and capability, not caller order
   // status. At most one external effect per round, never ship then label
   // on the same observation.
   // A hint may only suppress an incompatible lookup. The matching Core
   // receipt, live preflight and claim are still independently required.
   const shipScope=p.effectHint==='label'?null:await adapters.readEffectScope({...pin,effect:'ship',remainingMs:deadline-now()-5000});
   const labelScope=within()&&p.effectHint!=='ship'&&!shipScope?await adapters.readEffectScope({...pin,effect:'label',remainingMs:deadline-now()-5000}):null;
   const effect=shipScope?.status==='effect_scope'&&shipScope.effect==='ship'?'ship':
    labelScope?.status==='effect_scope'&&labelScope.effect==='label'?'label':null;
   if(!within()||!effect){
    diagnostic('scope',within()&&deadline-now()>5000?'d11_round_effect_not_eligible':'d11_round_budget_exhausted');
    return finish('d11_effect_pending',result(false,'d11_round_effect_not_eligible'));
   }
   const budgetPending=()=>{
    diagnostic('executor','d11_round_budget_exhausted',effect);
    return finish('d11_effect_pending',result(false,'d11_round_budget_exhausted'));
   };
   // A previous private label commit may have reached Core after the Hub
   // stopped waiting. Use the existing conditional finish with a fresh
   // observation, before downloading or claiming another label.
   if(effect==='label'&&typeof adapters.tryFinishAvailable==='function'&&deadline-now()>=15000){
    let recovered;
    try{recovered=await adapters.tryFinishAvailable({...scope,remainingMs:deadline-now()-10000});}
    catch{recovered={status:'unconfirmed'};}
    diagnostic('label_completion_probe',recovered?.status==='finished'?'d11_label_recovered':
     recovered?.status==='refused'?'d11_label_not_yet_confirmed':
     recovered?.status==='not_attempted'?'d11_label_probe_not_attempted':'d11_label_probe_unconfirmed','label');
    if(recovered?.status==='finished')return result(true,'already_available',{orderSn:scope.orderSn,leaseReleased:true,queueOutcome:'complete'});
    if(!['refused','not_attempted'].includes(recovered?.status))
     return result(false,'d11_round_finish_unconfirmed',{orderSn:scope.orderSn,leaseReleased:false,reconciliationRequired:true});
    // A definite refusal does not authorize any effect. Continue only through
    // the existing executor's independent scope, fiscal and claim checks.
    if(deadline-now()<=5000)return budgetPending();
   }
   // Pass the already verified result, not another expensive read/observation.
   // Both executors independently recheck receipt and live detail before any
   // claim, transport, or attachment.
   let served=false;
   const reconcile=async q=>{
    if(served||!within()||q.accountId!==accountId||q.leaseId!==scope.leaseId||q.revision!==scope.revision
     ||q.expectedOrderSn!==scope.orderSn)return {ok:false};
    served=true;return p;
   };
   const execute=(effect==='ship'?makeShip:makeLabel)({enabled,now,call,getEnv,adapters,reconcile});
   // Reserve Core final confirmation inside the existing round budget.
   const effectDeadline=deadline-5000;
   if(now()>=effectDeadline)return budgetPending();
   const x=await execute({...scope,deadline:effectDeadline});
   diagnostic('executor',x?.code,effect);
   effects=x?.effects===0||x?.effects===1?x.effects:null;
   if(x?.reconciliationRequired===true||effects===null)
    return finish('d11_effect_requires_review',result(false,'d11_round_effect_requires_review',{effects,reconciliationRequired:true}),x?.missing);
   if(effect==='label'&&x?.ok===true&&['label_attached','already_available'].includes(x.code)&&id(x.documentId))
    return finish('d11_label_available',result(true,x.code,{effects,documentId:x.documentId,orderSn:scope.orderSn}));
   const fiscalCode=effect==='ship'&&x?.ok===false&&effects===0&&x?.reconciliationRequired!==true&&['invoice_pending_in_seller_center','fiscal_not_confirmed_by_shopee','fiscal_review_required','fiscal_profile_not_configured'].includes(x?.code)?x.code:'d11_effect_pending';
   return finish(fiscalCode,result(x?.ok===true||['document_task_created_check_later','document_processing'].includes(x?.code),
     x?.code??'d11_round_effect_pending',{effects,orderSn:scope.orderSn}));
  }catch{
   // The unknown operation is never replayed in this round. The existing
   // queue quarantines the selected candidate while other orders can proceed.
   return finish('d11_effect_requires_review',result(false,'d11_round_unconfirmed',{ordersWritten:writes===1?1:null,effects:null,reconciliationRequired:true}));
  }
 };
}

// One shared private scheduler entry; the caller cannot choose account/order.
// Core chooses the next admitted idle account and its persisted turn.
const competingFlags=['SHOPEE_D10_ENABLED','SHOPEE_LIVE_COMMIT_ENABLED','SHOPEE_LIVE_AUTO_COMMIT_ENABLED',
 'SHOPEE_LIVE_CYCLE_ENABLED','SHOPEE_LIVE_SHIP_ORDER_ENABLED','SHOPEE_LIVE_SHIP_ORDER_ROUTE_ENABLED',
 'SHOPEE_LIVE_LABEL_SYNC_ENABLED','SHOPEE_LIVE_LABEL_CREATE_ENABLED','SHOPEE_LIVE_OAUTH_REFRESH_ENABLED',
 'SHOPEE_ADAO_AUTO_INTAKE_ENABLED','SHOPEE_ADAO_CYCLE_ENABLED','SHOPEE_ADAO_AUTO_SHIP_ENABLED',
 'SHOPEE_ADAO_LABEL_SYNC_ENABLED','SHOPEE_CELIVIO_C6_RAW_ONCE_ENABLED','SHOPEE_CELIVIO_C7_LABEL_SYNC_ENABLED',
 'SHOPEE_CELIVIO_NEW_PILOT_RAW_ENABLED','SHOPEE_CELIVIO_NEW_PILOT_COMMIT_ENABLED',
 'SHOPEE_CELIVIO_NEW_PILOT_SHIP_ENABLED','SHOPEE_CELIVIO_NEW_PILOT_LABEL_ENABLED'];
export const d11CycleAdmitted=getEnv=>getEnv('SHOPEE_D11_RECURRING_ENABLED')==='true'&&!competingFlags.some(k=>String(getEnv(k)??'').trim().toLowerCase()==='true');
export function createD11ScheduledCycle({getEnv=k=>process.env[k],call,now=Date.now,
 adapters=createD11BridgeAdapters({enabled:getEnv('SHOPEE_D11_RECURRING_ENABLED')==='true',call}),
 round=createD11RecurringRound({enabled:getEnv('SHOPEE_D11_RECURRING_ENABLED')==='true',
  intakeCommitEnabled:getEnv('SHOPEE_D11_INTAKE_ENABLED')==='true',getEnv,now,call,adapters})}={}){
 const admitted=()=>d11CycleAdmitted(getEnv);
 async function once({deadline}={}){
  if(getEnv('SHOPEE_D11_RECURRING_ENABLED')!=='true')return result(false,'d11_cycle_disabled');
  if(competingFlags.some(k=>String(getEnv(k)??'').trim().toLowerCase()==='true'))
   return result(false,'d11_competing_writer_enabled');
  try{
   const p=await adapters.selectAccount();
   if(p?.status==='no_admitted_account')return result(true,'d11_no_admitted_account');
   if(p?.status!=='selected'||!id(p.accountId)||(!universalAdmission()&&legacy.has(p.accountId.toLowerCase()))||typeof p.discoveryTurn!=='boolean')
    return result(false,'d11_account_selection_unconfirmed');
   const r=await round({accountId:p.accountId,discoveryTurn:p.discoveryTurn,...(deadline===undefined?{}:{deadline})});
   return {...r,accountId:p.accountId};
  }catch{return {...result(false,'d11_cycle_unconfirmed',{reconciliationRequired:true}),...(deadline===undefined?{}:{ordersWritten:null,effects:null})};}
 }
 const multiple=createD11MicrocycleDriver({roundOnce:once,now,stillEnabled:()=>admitted()&&getEnv('SHOPEE_D11_MICROCYCLES_ENABLED')==='true'});
 const observeSingle=createD11SingleRoundObserver({roundOnce:once,now});
 return async function cycle(){
  if(!admitted())return once();
  if(getEnv('SHOPEE_D11_MICROCYCLES_ENABLED')!=='true')return observeSingle();
  return multiple();
 };
}
