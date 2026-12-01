// Candidate Shadow-only worker. No runtime registration or commercial executor.
import {pushTaskIdentity} from './shopee-push-dispatch-candidate.mjs';
const terminal=new Set(['shadow_would_request_core_selection','shadow_not_admitted','shadow_busy','shadow_policy_unconfirmed','shadow_scope_mismatch','shadow_scope_changed','shadow_event_refused']);
export function makePushShadowWorker({enabled=false,claim,assess,finish}={}){
 return async task=>{
  const result=code=>({code,ordersWritten:0,effects:0});
  if(enabled!==true||[claim,assess,finish].some(v=>typeof v!=='function'))return result('worker_disabled');
  if(!task||Object.keys(task).length!==2||typeof task.eventKey!=='string'||!/^[0-9a-f]{64}$/.test(task.eventKey)||task.taskId!==pushTaskIdentity(task.eventKey))return result('worker_invalid_task');
  let g;try{g=await claim(task.eventKey);}catch{return result('worker_claim_unconfirmed');}
  if(g===null)return result('worker_not_claimed');
  if(!Number.isSafeInteger(g)||g<=0)return result('worker_claim_unconfirmed');
  let a;try{a=await assess(task);}catch{return result('worker_assessment_unconfirmed');}
  if(a?.shadow!==true||a.ordersWritten!==0||a.effects!==0||!terminal.has(a.code))return result('worker_assessment_unconfirmed');
  try{if(await finish(task.eventKey,g,a.code)!==true)return result('worker_finish_unconfirmed');}
  catch{return result('worker_finish_unconfirmed');}
  return result('worker_shadow_recorded');
 };
}
