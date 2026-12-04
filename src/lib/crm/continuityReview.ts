import { getCanonicalNextAction } from './canonical/nextActions';
import { getCanonicalResult } from './canonical/results';
import { getCrmTransition } from './canonical/transitions';
import { normalizeCrmStage } from './model';

/** S2: local review of a recorded CRM obligation. No writer or inferred facts. */
export type CrmContinuityTask = {
  id: string;
  contact_id: string | null;
  source: string | null;
  status: string;
  title: string | null;
  scheduled_date: string | null;
  scheduled_time: string | null;
  assigned_to: string | null;
};
export type CrmRecordedAction = {contactId:string; title:string|null; dueAt:string|null; source:'official_task'|'contact'};
export type CrmContinuityBasis = {key:string;taskId:string|null;title:string;day:string|null;time:string|null;assignedTo:string|null;reason?:string};

/** Empty selection means preserve; explicit unassigned is not the same as omission. */
export function crmAssignmentPatch(assignedTo?:string|null): {assigned_to?:string|null} {
  return assignedTo === undefined ? {} : {assigned_to:assignedTo};
}
export function crmAssignmentSelection(value:string):string|null|undefined {
  return value === '' || value === '__preserve__' ? undefined : value === '__unassigned__' ? null : value;
}
export function crmUniqueOfficialTask(contactId:string, rows:readonly CrmContinuityTask[]|null):CrmContinuityTask|null {
  if(!rows)return null;
  const active=rows.filter(t=>t.contact_id===contactId&&t.source==='crm_next_action'&&['pendente','andamento'].includes(t.status));
  return active.length===1?active[0]:null;
}
/** Do not derive a clock time from legacy defaults or manufacture an obligation. */
export type CrmContinuityEvidence = {conversationId:string|null;resultCode:string|null;resultAt:string|null;lastInboundAt:string|null;lastMessageAt:string|null;stage:string|null;status:string|null;needsReply:boolean;returnAt:string|null;blocked:boolean};

export function crmContinuityBasis(input:{contactId:string;scope:string;action:CrmRecordedAction|null;rows:readonly CrmContinuityTask[]|null;restricted:boolean;evidence?:CrmContinuityEvidence|null}):CrmContinuityBasis|null {
  if(input.restricted||!input.action||input.action.contactId!==input.contactId||input.evidence?.blocked)return null;
  if(input.action.source==='contact'){
    // No task is not itself a fact. Only the explicit recorded intent plus a compatible recorded Result can ground a future return.
    const e=input.evidence;
    if(!e||!input.rows||input.rows.some(t=>t.contact_id===input.contactId&&t.source==='crm_next_action'&& !['concluído','concluida','concluido'].includes(t.status)))return null;
    if(!e.conversationId||e.needsReply||e.status!=='open'||e.returnAt||input.action.dueAt||!e.stage||['perdido','fechado'].includes(normalizeCrmStage(e.stage)))return null;
    const result=getCanonicalResult(e.resultCode);
    const action=getCanonicalNextAction('CRM-PA-014');
    if(!result||!action||input.action.title?.trim()!==action.label||!e.resultAt||!Number.isFinite(Date.parse(e.resultAt)))return null;
    if(e.lastInboundAt&&(!Number.isFinite(Date.parse(e.lastInboundAt))||Date.parse(e.lastInboundAt)>Date.parse(e.resultAt)))return null;
    // Check whether a human-provided future moment could be legal; the preview does not assert one is already agreed.
    const decision=getCrmTransition({result:result.code,currentStage:normalizeCrmStage(e.stage),currentNextAction:action.code,currentNextActionDate:null,currentReturnAt:null,conversationStatus:e.status,needsReply:e.needsReply,operationalContext:{hasLegitimateFutureReason:true,hasConcreteReturnMoment:true,supportedNextAction:action.code}});
    if(decision.nextAction.value!==action.code||decision.handoff.required||!['REQUIRED_FUTURE','OPTIONAL_FUTURE'].includes(decision.temporal.policy)||!action.canBeFuture)return null;
    return {key:JSON.stringify([input.scope,input.action,e]),taskId:null,title:action.label,day:null,time:null,assignedTo:null,reason:`Resultado registrado: ${result.label}. Retomada compatível com a intenção registrada; confirme a necessidade e o momento.`};
  }
  const task=crmUniqueOfficialTask(input.contactId,input.rows);
  if(!task||!task.title?.trim()||task.title.trim()!==input.action.title?.trim())return null;
  const day=task.scheduled_date&&/^\d{4}-\d{2}-\d{2}$/.test(task.scheduled_date)?task.scheduled_date:null;
  const time=task.scheduled_time?.match(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/)?task.scheduled_time.slice(0,5):null;
  return {key:JSON.stringify([input.scope,input.action,task.id,task.status,task.title,task.scheduled_date,task.scheduled_time,task.assigned_to]),taskId:task.id,title:task.title,day,time,assignedTo:task.assigned_to};
}
export function crmContinuityStillCurrent(expected:CrmContinuityBasis, fresh:CrmContinuityBasis|null):boolean {
  return fresh!==null&&expected.key===fresh.key;
}

/** Compare official reads; never turn missing/failed reads into approval. */
export function crmContinuityFactsMatch(e:CrmContinuityEvidence, row:{id:string;status:string|null;needs_reply:boolean|null;return_at:string|null;last_inbound_at:string|null;last_message_at:string|null}|null, result:{interaction_date:string;event_metadata:unknown}|null):boolean{
 const same=(a:string|null,b:string|null)=>a===b||Boolean(a&&b&&Number.isFinite(Date.parse(a))&&Date.parse(a)===Date.parse(b));
 const code=result?.event_metadata&&typeof result.event_metadata==='object'&&'result_code' in result.event_metadata?result.event_metadata.result_code:null;
 return Boolean(row&&result&&row.id===e.conversationId&&row.status===e.status&&row.needs_reply===e.needsReply&&same(row.return_at,e.returnAt)&&same(row.last_inbound_at,e.lastInboundAt)&&same(row.last_message_at,e.lastMessageAt)&&code===e.resultCode&&same(result.interaction_date,e.resultAt));
}
