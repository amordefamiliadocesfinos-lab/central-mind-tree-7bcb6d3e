// E2.5 shadow candidate only; no runtime import or D11 writer dependency.
import {pushTaskIdentity} from './shopee-push-dispatch-candidate.mjs';
const key=k=>typeof k==='string'&&/^[0-9a-f]{64}$/.test(k);
const uuid=k=>typeof k==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(k);
const pos=n=>Number.isSafeInteger(n)&&n>0;
const gen=n=>Number.isSafeInteger(n)&&n>=0;
const exact=(o,fields)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===fields.length&&fields.every(k=>Object.hasOwn(o,k));
const result=(code)=>Object.freeze({code,ordersWritten:0,effects:0,shadow:true});
export function makeD11PushShadow({enabled=false,readEvent,readAdmission,now=Date.now,observe=()=>{}}={}){
 return async task=>{
  const finish=code=>{try{observe({code});}catch{}return result(code);};
  if(enabled!==true||typeof readEvent!=='function'||typeof readAdmission!=='function')return finish('shadow_disabled');
  if(!exact(task,['eventKey','taskId'])||!key(task.eventKey)||task.taskId!==pushTaskIdentity(task.eventKey))return finish('shadow_invalid_task');
  let e;try{e=await readEvent(task.eventKey);}catch{return finish('shadow_event_unavailable');}
  if(!e||e.eventKey!==task.eventKey||e.dispatchState!=='dispatched'||!uuid(e.accountId)||!pos(e.shopId)||!pos(e.partnerId)||e.code!==3||e.schemaVersion!==1||typeof e.orderSn!=='string'||! /^[A-Za-z0-9]{8,100}$/.test(e.orderSn))return finish('shadow_event_refused');
  // Admission is a read-only snapshot, not a lease or authority to execute.
  let a;try{a=await readAdmission(task.eventKey);}catch{return finish('shadow_admission_unavailable');}
  if(!a||a.accountId!==e.accountId||a.partnerId!==e.partnerId||a.shopId!==e.shopId||!gen(a.generation))return finish('shadow_scope_mismatch');
  if(a.mode!=='d11'||a.active!==true||a.enabled!==true||a.paused!==false||a.halted!==false||!pos(a.policyRevision))return finish('shadow_not_admitted');
  if(a.leaseActive!==false)return finish('shadow_busy');
  const checked=now();
  if(!Number.isFinite(checked)||!Number.isSafeInteger(a.checkedAt)||a.checkedAt>checked||checked-a.checkedAt>5000||
    a.intakeAdmitted!==true||a.discoverAdmitted!==true||!Number.isSafeInteger(a.discoverExpiresAt)||a.discoverExpiresAt<=checked+90000)
    return finish('shadow_policy_unconfirmed');
  // Second snapshot detects observed generation/policy change or scheduler acquisition.
  let b;try{b=await readAdmission(task.eventKey);}catch{return finish('shadow_admission_unavailable');}
  const end=now();
  if(!b||!Number.isFinite(end)||!Number.isSafeInteger(b.checkedAt)||b.checkedAt<a.checkedAt||b.checkedAt>end||end-b.checkedAt>5000||
    ['accountId','partnerId','shopId','generation','mode','active','enabled','paused','halted','policyRevision','leaseActive','intakeAdmitted','discoverAdmitted','discoverExpiresAt'].some(k=>b[k]!==a[k])||
    b.discoverExpiresAt<=end+90000)return finish('shadow_scope_changed');
  // Event status never grants intake/ship/label or selects the D11 candidate.
  return finish('shadow_would_request_core_selection');
 };
}
