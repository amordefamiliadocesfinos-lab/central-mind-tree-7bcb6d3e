// G6.5.3 isolated candidate. No runtime registration, SQL, transport, writer or lease acquisition.
// An event hint is NOT a Core selection, lease, official observation or commercial authority.
import {createHash} from 'node:crypto';
import {makeD11PushShadow} from './shopee-push-d11-shadow-candidate.mjs';
const ACCOUNT='d26c7a30-aa4a-4441-8012-600d70453689', SHOP=1357031949, PARTNER=2047685;
const pos=v=>Number.isSafeInteger(v)&&v>0;
const status=v=>typeof v==='string'&&/^[A-Z][A-Z0-9_]{0,63}$/.test(v);
const order=v=>typeof v==='string'&&/^[A-Za-z0-9]{8,100}$/.test(v);
const hash=e=>createHash('sha256').update(JSON.stringify([
 'shopee-order-status-v1',e.partnerId,e.shopId,e.orderSn,e.status,e.updateTime
])).digest('hex');
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const fields=['eventKey','accountId','shopId','partnerId','code','schemaVersion','orderSn','dispatchState','status','updateTime'];
const validEvent=(e,k)=>exact(e,fields)&&e.eventKey===k&&e.accountId===ACCOUNT&&e.shopId===SHOP&&e.partnerId===PARTNER&&e.code===3&&e.schemaVersion===1&&e.dispatchState==='dispatched'&&order(e.orderSn)&&status(e.status)&&pos(e.updateTime)&&hash(e)===k;
const result=(code,hint=null)=>Object.freeze({code,hint,shadow:true,ordersWritten:0,effects:0});
export function makePushSelectionHintCandidate({enabled=false,readVersionedEvent,readAdmission,now=Date.now}={}){
 return async task=>{
  if(enabled!==true||typeof readVersionedEvent!=='function'||typeof readAdmission!=='function')return result('hint_disabled');
  let event,admission;
  const start=now();
  if(!Number.isFinite(start))return result('hint_clock_invalid');
  const assess=makeD11PushShadow({enabled:true,now,
   readEvent:async k=>{
    const e=await readVersionedEvent(k);
    if(!validEvent(e,k)||e.updateTime>Math.floor(start/1000))return null;
    event=Object.freeze({...e});
    return event;
   },
   readAdmission:async k=>{
    const a=await readAdmission(k);
    admission=a&&Object.freeze({...a});
    return admission;
   }
  });
  const a=await assess(task), end=now();
  if(a.code!=='shadow_would_request_core_selection')return result(a.code);
  if(!event||!admission||!Number.isFinite(end)||end<start||end-start>5000)return result('hint_budget_unconfirmed');
  // Stable event identity for future durable idempotence; no claim or reservation here.
  const hint=Object.freeze({eventKey:event.eventKey,accountId:event.accountId,shopId:event.shopId,
   partnerId:event.partnerId,orderSn:event.orderSn,status:event.status,updateTime:event.updateTime,
   generation:admission.generation,policyRevision:admission.policyRevision});
  return result('hint_candidate_only',hint);
 };
}
// Pure comparison of a future trusted, scoped official-detail projection. No HTTP or
// persistence. A matching result is evidence only; it cannot authorize an effect.
export function comparePushHintDetail(hint,detail){
 const out=code=>result(code);
 if(!hint||!((hint.accountId===ACCOUNT&&hint.shopId===SHOP)||(hint.accountId==='f81cb160-badf-4382-863e-b8fd78bdfe7a'&&hint.shopId===255964662))||hint.partnerId!==PARTNER||
  !order(hint.orderSn)||!status(hint.status)||!pos(hint.updateTime)||hash(hint)!==hint.eventKey)
  return out('hint_invalid');
 if(!detail||detail.accountId!==hint.accountId||detail.shopId!==hint.shopId||
  detail.partnerId!==hint.partnerId||detail.orderSn!==hint.orderSn||
  !pos(detail.updateTime)||!status(detail.status))return out('detail_unconfirmed');
 if(detail.updateTime<hint.updateTime)return out('detail_older_version');
 if(detail.updateTime===hint.updateTime)return out(detail.status===hint.status?'detail_exact_version':'detail_same_version_conflict');
 return out(detail.status===hint.status?'detail_newer_same_status':'detail_newer_changed_status');
}
