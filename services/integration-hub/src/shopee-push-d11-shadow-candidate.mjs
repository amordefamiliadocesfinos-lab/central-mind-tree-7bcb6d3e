// E2.5 shadow candidate only; no runtime import or D11 writer dependency.
import {pushTaskIdentity} from './shopee-push-dispatch-candidate.mjs';
const key=k=>typeof k==='string'&&/^[0-9a-f]{64}$/.test(k);
const uuid=k=>typeof k==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(k);
const pos=n=>Number.isSafeInteger(n)&&n>0;
const gen=n=>Number.isSafeInteger(n)&&n>=0;
const exact=(o,fields)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===fields.length&&fields.every(k=>Object.hasOwn(o,k));
const result=(code)=>Object.freeze({code,ordersWritten:0,effects:0,shadow:true});
export function makeD11PushShadow({enabled=false,readEvent,readAdmission,observe=()=>{}}={}){
 return async task=>{
  const finish=code=>{try{observe({code});}catch{}return result(code);};
  if(enabled!==true||typeof readEvent!=='function'||typeof readAdmission!=='function')return finish('shadow_disabled');
  if(!exact(task,['eventKey','taskId'])||!key(task.eventKey)||task.taskId!==pushTaskIdentity(task.eventKey))return finish('shadow_invalid_task');
  let e;try{e=await readEvent(task.eventKey);}catch{return finish('shadow_event_unavailable');}
  if(!e||e.eventKey!==task.eventKey||e.dispatchState!=='dispatched'||!uuid(e.accountId)||!pos(e.shopId)||!pos(e.partnerId)||e.code!==3||e.schemaVersion!==1||typeof e.orderSn!=='string'||! /^[A-Za-z0-9]{8,100}$/.test(e.orderSn))return finish('shadow_event_refused');
  // Admission is a read-only snapshot, not a lease or authority to execute.
  let a;try{a=await readAdmission(e.accountId);}catch{return finish('shadow_admission_unavailable');}
  if(!a||a.accountId!==e.accountId||a.partnerId!==e.partnerId||a.shopId!==e.shopId||!gen(a.generation))return finish('shadow_scope_mismatch');
  if(a.mode!=='d11'||a.active!==true||a.enabled!==true||a.paused!==false||a.halted!==false||!pos(a.policyRevision))return finish('shadow_not_admitted');
  if(a.leaseActive!==false)return finish('shadow_busy');
  // Event status never grants intake/ship/label or selects the D11 candidate.
  return finish('shadow_would_request_core_selection');
 };
}
