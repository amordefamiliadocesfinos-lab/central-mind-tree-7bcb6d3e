import React, { useState, useRef, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { AttendanceActionBar } from '../../src/components/crm/AttendanceActionBar';
import type { CrmAttendanceOpenRequest } from '../../src/lib/crm/resultRegistrationPresentation';
import { finalizeCrmWriteReceipt, listCrmSessionReceipts, hasConfirmedCrmTask, type CrmWriteReceipt } from '../../src/lib/crm/attendanceCommandSafety';
import { getCrmInboxNavigationBlockReason, getCrmPendingActionRecovery } from '../../src/lib/crm/crmGlobalNavigation';
import { getPostSaleDeliveryReview, evaluatePostSaleApproach } from '../../src/lib/crm/postSaleApproach';
import { recentCommercialReferences } from '../../src/lib/crm/recentCommercialReference';
import { getCrmSocialContextReviewHint, getCrmSelectedContextReviewHint, shouldReadCrmContextReview, getCrmQueuePreviewReviewHint } from '../../src/lib/crm/socialEventReview';
import { createInboxReadQueue } from '../../src/lib/crm/inboxReadQueue';
import { getCrmInboxOrientation, getCrmOrientationShortcut } from '../../src/lib/crm/inboxOrientation';
import { projectCrmOperationalState } from '../../src/lib/crm/operationalProjection';
import { getCrmPriority, getCrmOutOfQueueReview } from '../../src/lib/crm/priority';
import { withOpenOccurrenceGuidance, guardPrematurePurchaseCommitment, normalizeReplyResponse } from '../../src/lib/crm/aiReplySuggestion';
import type { CrmAiContext } from '../../src/lib/crm/aiContext';
import { getMetaWindowPresentation, hasMetaWindowEvidenceMismatch, isMetaCustomerServiceWindowOpen } from '../../src/lib/crm/whatsappOperational';

import {canPrepareCrmNextActionReview,advanceCrmSuggestionEpoch,createCrmSuggestionHandoff,decideCrmSuggestion,emptyCrmSuggestionReview,getCrmDraftPreparationDecision,type CrmSuggestionEpoch} from '../../src/lib/crm/suggestionReview';
import {resolveCrmAttendanceOpenRequest} from '../../src/lib/crm/resultRegistrationPresentation';
import {CrmAssistantCard,type CrmAssistantAnalysis} from '../../src/components/crm/CrmAssistantCard';
import { crmAssignmentPatch, crmAssignmentSelection, crmContinuityBasis, crmContinuityStillCurrent, crmContinuityFactsMatch, crmUniqueOfficialTask, type CrmContinuityTask } from '../../src/lib/crm/continuityReview';
function assert(ok: unknown, label: string) { if (!ok) throw Error(label); }
const due='2026-12-03T12:00:00Z';
const receipt: CrmWriteReceipt={contactId:'lab-a',conversationId:'conv-a',kind:'result',label:'Reposição solicitada',resultCode:'CRM-RES-032',recordedAt:'2026-12-02T20:00:00Z',actionTitle:'Conduzir nova compra',dueAt:null,status:'reading',startedAtMs:100,sessionScope:'lab-only'};
const current={id:'lab-a',conversation_id:'conv-a',last_result_code:'CRM-RES-032',last_result_at:receipt.recordedAt!,official_task_present:false,next_action_title:null,next_action_text:'Conduzir nova compra',next_action_date:null,return_at:null,attendance_state:'responder'};
async function verifyPure() {
 const checked: string[]=[];
 const check=(ok: unknown,label:string)=>{assert(ok,label);checked.push(label);};
 const firstReview=decideCrmSuggestion(emptyCrmSuggestionReview(),'reply','prepared');
 check(firstReview.result==='pending'&&firstReview.reply==='prepared','S1.2 revisão independente');
 const rejected=decideCrmSuggestion(firstReview,'result','rejected');
 check(rejected.reply==='prepared'&&decideCrmSuggestion(rejected,'result','prepared')===rejected,'S1.2 rejeição independente');
 const action={resultCode:'CRM-RES-001',nextActionCode:'test-canonical-action',noImmediateAction:false};
 const actionReview=decideCrmSuggestion(emptyCrmSuggestionReview(),'nextAction','prepared');
 check(actionReview.result==='pending'&&actionReview.reply==='pending'&&actionReview.nextAction==='prepared','S4B preparação independente');
 check(canPrepareCrmNextActionReview(emptyCrmSuggestionReview(),'CRM-RES-001',action),'S4B ação definida elegível para revisão');
 check(!canPrepareCrmNextActionReview(rejected,'CRM-RES-001',action)&&!canPrepareCrmNextActionReview(actionReview,'CRM-RES-001',action),'S4B resultado rejeitado e preparação repetida não elegíveis');
 check(!canPrepareCrmNextActionReview(emptyCrmSuggestionReview(),'CRM-RES-032',action)&&!canPrepareCrmNextActionReview(emptyCrmSuggestionReview(),'CRM-RES-001',{...action,nextActionCode:null}),'S4B divergência ou ambiguidade não prepara');
 const rejectedAction=decideCrmSuggestion(firstReview,'nextAction','rejected');
 check(rejectedAction.result==='pending'&&rejectedAction.reply==='prepared'&&rejectedAction.nextAction==='rejected','S4B rejeição preserva sugestões irmãs');
 const e1=advanceCrmSuggestionEpoch(null,'A'), e2=advanceCrmSuggestionEpoch(e1,'B'),e3=advanceCrmSuggestionEpoch(e2,'A');
 check(e1!==e3&&advanceCrmSuggestionEpoch(e3,'A')===e3,'S1.2 A-B-A');
 check(getCrmDraftPreparationDecision({text:'manual',attachment:false,sending:false},'novo')==='confirm_replace'&&getCrmDraftPreparationDecision({text:'',attachment:true,sending:false},'novo')==='blocked','S1.2 proteção rascunho/anexo');
 check(!resolveCrmAttendanceOpenRequest({request:{id:1,mode:'outcome',contextKey:'a',presetResultCode:'CRM-RES-001',suggestionReview:{isCurrent:()=>false,onAccepted:()=>{throw Error('stale')}}},contextKey:'a',activeMode:null,blocked:false}),'S1.2 handoff desatualizado recusado');
 let contextOK=true,analysisOK=true,accepted=0;
 const handoff=createCrmSuggestionHandoff({contextCurrent:()=>contextOK,analysisCurrent:()=>analysisOK,accepted:()=>accepted++});
 analysisOK=false;handoff.onAccepted();
 check(!handoff.isCurrent()&&accepted===0,'S1.3 solicitação não aceita após descartar análise');
 analysisOK=true;handoff.onAccepted();handoff.onAccepted();analysisOK=false;
 check(handoff.isCurrent()&&accepted===1,'S1.3 aceite único e formulário independente da análise');
 contextOK=false;
 check(!handoff.isCurrent(),'S1.3 formulário aceito invalida por mudança do contexto');
 const open=projectCrmOperationalState({contactId:'lab-a',conversationId:'conv-a',last_result_code:'CRM-RES-024',next_action_title:'Tratar ocorrência',official_task_present:true,needs_reply:false});
 check(open.lastResultCode==='CRM-RES-024' && open.obligation?.title==='Tratar ocorrência' && open.obligation.dueAt===null,'R01 ocorrência aberta sem data preservada na projeção');
 const occurrenceContext={contact:{id:'lab-a'},conversation:{id:'conv-a'},lastResult:{code:'CRM-RES-024'},operational:open} as unknown as CrmAiContext;
 const occurrence=withOpenOccurrenceGuidance(occurrenceContext,normalizeReplyResponse({suggested_reply:null}));
 check(occurrence.reply===null&&occurrence.reason.includes('sem data registrada')&&occurrence.reason.includes('não comprova resolução'),'R01 orientação do Assistente preserva ocorrência sem prazo');
 const purchase={result:{code:'CRM-RES-032',label:'Reposição solicitada'}};
 check(guardPrematurePurchaseCommitment(normalizeReplyResponse({suggested_reply:'Vou preparar seu pedido e enviar o link de pagamento.'}),purchase).reply===null,'RR02 compromisso prematuro bloqueado');
 const safe='Vou conferir disponibilidade, quantidade e valor antes de confirmar.';
 check(guardPrematurePurchaseCommitment(normalizeReplyResponse({suggested_reply:safe}),purchase).reply===safe,'RR02 conferência legítima preservada');
 const message={id:'m',conversation_id:'conv-a',sender:'agent',source:'crm',message_type:'text',delivery_status:'sent',created_at:'2026-12-02T10:00:00Z',content:'Terça-feira: 70 alfajores, R$ 210.'};
 const references=recentCommercialReferences([message],'conv-a','Vou conferir');
 check(references[0]?.kinds.length===3 && recentCommercialReferences([message],'conv-b','Vou conferir').length===0,'R02 referências prazo valor quantidade, isolamento');
 check(getCrmSocialContextReviewHint([{direction:'inbound',message_type:'sticker'},{direction:'inbound',message_type:'text',content:'Quero comprar 70 alfajores'}])?.includes('mensagem anterior de outro tipo'),'R03 figurinha não apaga solicitação');
 const before=getCrmPriority({needs_reply:true,attendance_state:'responder'});
 const spam=getCrmSocialContextReviewHint([{direction:'inbound',message_type:'text',content:'Ganhe R$ 350 https://example.invalid'}]);
 check(spam?.includes('Possível spam') && before.level===getCrmPriority({needs_reply:true,attendance_state:'responder'}).level,'RR03 sinal sem reclassificar');
 const evidence={needsReply:false,lastInboundAt:'2026-12-02T18:00:00Z',lastMessageAt:'2026-12-02T18:00:00Z',lastOutboundAt:null};
 const offer='Ganhe R$ 350 https://example.invalid';
 check(shouldReadCrmContextReview(evidence) && getCrmQueuePreviewReviewHint({...evidence,preview:offer})?.includes('Possível spam'),'F02 sinal forte independente do motivo de prioridade');
 check(getCrmSelectedContextReviewHint([{direction:'inbound',message_type:'text',content:offer}],false)?.includes('Possível spam'),'F02 conversa selecionada sem criar obrigação de resposta');
 check(getCrmQueuePreviewReviewHint({...evidence,preview:'😊'})===null && getCrmSelectedContextReviewHint([{direction:'inbound',message_type:'sticker'}],false)===null,'F02 não ampliar aviso social sem pendência');
 check(!shouldReadCrmContextReview({...evidence,lastOutboundAt:evidence.lastInboundAt}) && !getCrmQueuePreviewReviewHint({...evidence,lastMessageAt:null,preview:offer}),'F02 direção ou data não verificável não cria aviso no cartão');
 check(getCrmSelectedContextReviewHint([{direction:'inbound',message_type:'text',content:'Quero comprar alfajores https://example.invalid'}],false)===null,'F02 link comercial legítimo não sinalizado');
 check(getCrmSelectedContextReviewHint([{direction:'inbound',message_type:'text',content:'Bom dia'},{direction:'outbound',message_type:'text'},{direction:'inbound',message_type:'text',content:offer}],false)===null,'F02 não ressuscitar alerta anterior à resposta');
 const now=Date.parse('2026-12-03T18:00:00Z');
 check(getMetaWindowPresentation(null,now).state==='unknown' && !isMetaCustomerServiceWindowOpen(null,now),'F03 dado ausente não equivale a vencimento confirmado e bloqueia envio');
 check(getMetaWindowPresentation('2026-12-03T18:00:01Z',now).state==='unknown' && !isMetaCustomerServiceWindowOpen('2026-12-03T18:00:01Z',now),'F03 timestamp futuro não abre janela');
 check(getMetaWindowPresentation('2026-12-02T18:00:00Z',now).state==='open' && isMetaCustomerServiceWindowOpen('2026-12-02T18:00:00Z',now),'F03 limite exato preserva contrato existente');
 check(getMetaWindowPresentation('2026-12-02T17:59:59Z',now).state==='closed' && !isMetaCustomerServiceWindowOpen('2026-12-02T17:59:59Z',now),'F03 janela vencida continua bloqueada');
 check(hasMetaWindowEvidenceMismatch(null,'2026-12-02T18:00:00Z')&&!hasMetaWindowEvidenceMismatch('2026-12-02T18:00:00Z','2026-12-02T15:00:00-03:00')&&!hasMetaWindowEvidenceMismatch(undefined,'2026-12-02T18:00:00Z'),'F03 divergência real de fonte, não formato ou consumidor sem projeção');
 const signal={eligible:true,deliveryDate:'2026-12-02'} as Parameters<typeof getPostSaleDeliveryReview>[0];
 const messages=[{direction:'inbound',content:'A transportadora fará a reentrega',createdAt:'2026-12-02T16:00:00Z'}];
 check(Boolean(getPostSaleDeliveryReview(signal,messages)) && !evaluatePostSaleApproach(signal,{optOut:false,conversationState:'em_atendimento',needsReply:false,lastInboundAt:null,lastOutboundAt:null,messages}).allowed,'R04 reentrega impede abordagem proativa');
 check(!evaluatePostSaleApproach(signal,{optOut:true,conversationState:null,needsReply:false,lastInboundAt:null,lastOutboundAt:null}).allowed,'R04 opt-out preservado');
 check(!finalizeCrmWriteReceipt(receipt,{...current,last_result_at:'2026-12-01T20:00:00Z'},8000,'2026-12-02T20:00:08Z'),'R06 leitura antiga não confirma');
 check(!finalizeCrmWriteReceipt({...receipt,status:'uncertain'},current,9000,'2026-12-02T20:00:09Z'),'R06 efeito incerto permanece');
 const confirmed=finalizeCrmWriteReceipt(receipt,current,15100,'2026-12-02T20:00:15Z');
 check(confirmed?.elapsedMs===15000 && listCrmSessionReceipts({'lab-a|conv-a':confirmed!},'lab-only').length===1 && !listCrmSessionReceipts({'lab-a|conv-a':confirmed!},'other').length,'RR05 tempo integral e isolamento do recibo');
 const reads:Array<(v:string)=>void>=[];
 const queue=createInboxReadQueue<string>(()=>new Promise(resolve=>reads.push(resolve)),()=>{throw Error('unexpected read failure')},5000);
 const first=queue.request(),second=queue.request();
 check(reads.length===1,'PE03.3 uma leitura ativa');
 reads[0]('old');check(await first==='old','PE03.3 primeira leitura');
 check(reads.length===2,'PE03.3 segunda leitura fresca');
 reads[1]('fresh');check(await second==='fresh','PE03.3 pedido posterior não recebe snapshot antigo');
 queue.stop();
 const task:CrmContinuityTask={id:'task-a',contact_id:'lab-a',source:'crm_next_action',status:'andamento',title:'Retomar contato',scheduled_date:'2026-12-05',scheduled_time:'14:30:00',assigned_to:'user-a'};
 const input={contactId:'lab-a',scope:'A|conv-a',action:{contactId:'lab-a',title:'Retomar contato',dueAt:null,source:'official_task' as const},rows:[task],restricted:false};
 const basis=crmContinuityBasis(input);
 check(basis?.taskId==='task-a'&&basis.time==='14:30'&&basis.assignedTo==='user-a','S2 revisão independente de novo Resultado');
 check(crmContinuityBasis({...input,rows:[{...task,scheduled_time:null}]})?.time===null,'S2 horário ausente não inventado');
 check(crmContinuityBasis({...input,restricted:true})===null&&crmContinuityBasis({...input,rows:null})===null,'S2 opt-out e leitura ausente');
 check(crmContinuityBasis({...input,action:{...input.action,source:'contact'}})===null,'S2 intenção não é tarefa oficial');
 check(crmContinuityBasis({...input,rows:[task,{...task,id:'dup'}]})===null&&crmUniqueOfficialTask('lab-b',[task])===null,'S2 duplicidade e contato divergente');
 check(!!basis&&!crmContinuityStillCurrent(basis,crmContinuityBasis({...input,scope:'B'}))&&!crmContinuityStillCurrent(basis,crmContinuityBasis({...input,rows:[{...task,assigned_to:'user-b'}]})),'S2 invalida mudança de contexto e responsável');
 check(!!basis&&!crmContinuityStillCurrent(basis,crmContinuityBasis({...input,rows:[{...task,scheduled_time:'15:30:00'}]})),'S2 invalida mudança de prazo');
 check(Object.keys(crmAssignmentPatch()).length===0&&crmAssignmentPatch(null).assigned_to===null&&crmAssignmentPatch('user-b').assigned_to==='user-b','S2 preservar, remover ou atribuir explicitamente');
 check(crmAssignmentSelection('__preserve__')===undefined&&crmAssignmentSelection('__unassigned__')===null,'S2 seleção não presume atribuição');
 const expected={contactId:'lab-a',source:'crm_next_action',title:'Retomar contato',day:'2026-12-05',time:'14:30',assignedTo:'user-a',taskId:'task-a'};
 const row={...task,title:'Retomar contato'};
 check(hasConfirmedCrmTask(expected,[row])&&!hasConfirmedCrmTask(expected,[{...row,assigned_to:'user-b'}])&&!hasConfirmedCrmTask(expected,[{...row,id:'other'}]),'S2 readback responsável e identidade');
 const e={conversationId:'conv-a',resultCode:'CRM-RES-008',resultAt:'2026-12-03T12:00:00Z',lastInboundAt:'2026-12-03T10:00:00Z',lastMessageAt:'2026-12-03T11:00:00Z',stage:'negociacao',status:'open',needsReply:false,returnAt:null,blocked:false};
 const unscheduled={...input,action:{...input.action,source:'contact' as const},rows:[],evidence:e};
 const planned=crmContinuityBasis(unscheduled);
 check(planned?.taskId===null&&planned.day===null&&planned.time===null&&planned.assignedTo===null,'S2 preparação sem tarefa com intenção canônica registrada');
 check(crmContinuityBasis({...unscheduled,action:null})===null&&crmContinuityBasis({...unscheduled,evidence:{...e,resultCode:'CRM-RES-002'}})===null,'S2 ausência ou incompatibilidade de fundamento');
 check(crmContinuityBasis({...unscheduled,evidence:{...e,lastInboundAt:'2026-12-04T12:00:00Z'}})===null&&crmContinuityBasis({...unscheduled,evidence:{...e,needsReply:true}})===null,'S2 fato posterior ou resposta pendente impede retomada');
 check(crmContinuityBasis({...unscheduled,rows:[task]})===null&&crmContinuityBasis({...unscheduled,rows:null})===null,'S2 não substitui obrigação existente nem leitura ausente');
 const conv={id:'conv-a',status:'open',needs_reply:false,return_at:null,last_inbound_at:e.lastInboundAt,last_message_at:e.lastMessageAt};
 const fact={interaction_date:e.resultAt,event_metadata:{result_code:e.resultCode}};
 check(crmContinuityFactsMatch(e,conv,fact)&&!crmContinuityFactsMatch(e,{...conv,needs_reply:true},fact)&&!crmContinuityFactsMatch(e,conv,null),'S2 fatos oficiais conferidos antes da confirmação');
 const reviewProjection=projectCrmOperationalState({contactId:'review',conversationId:'conv-review',status:'open',needs_reply:true,attendance_state:'em_atendimento'});
 const reviewOrientation=getCrmInboxOrientation(reviewProjection,{reviewRequired:true});
 check(reviewOrientation.priorityLevel==='P0'&&reviewOrientation.mode==='verify'&&getCrmOrientationShortcut(reviewOrientation)?.target==='history','S3 R02 orientação contextual sem reclassificação');
 check(getCrmOrientationShortcut(getCrmInboxOrientation(reviewProjection))?.target==='reply','S3 R02 demanda legítima mantém resposta');
 const boundary='2026-12-07T12:00:00Z', currentTime=new Date('2026-12-07T15:00:00Z');
 const inbound={status:'open',needs_reply:true,last_inbound_at:'2026-12-07T14:00:00Z'};
 check(getCrmOutOfQueueReview(inbound,boundary,currentTime)==='new_inbound'&&getCrmOutOfQueueReview(inbound,'2026-12-07T14:00:00Z',currentTime)===null,'S3 R03 fato posterior e nova exclusão');
 check(getCrmOutOfQueueReview({...inbound,commercial_opt_out:true},boundary,currentTime)===null,'S3 R03 opt-out');
 check(getCrmOutOfQueueReview({status:'resolved',official_task_present:true,next_action_date:'2026-12-07T14:00:00Z'},boundary,currentTime)==='due_commitment','S3 R03 obrigação oficial devida');
 return checked;
}
function Lab(){
 const [scope,setScope]=useState('lab-a|conv-a');
 const [request,setRequest]=useState<CrmAttendanceOpenRequest|null>(null);
 const [mode,setMode]=useState<'outcome'|'snooze'|null>(null);
 const [review,setReview]=useState(0);
 const [portal,setPortal]=useState<HTMLDivElement|null>(null);
 const [calls,setCalls]=useState<string[]>([]);
 const [allow,setAllow]=useState(false);
 const [writeBlocked,setWriteBlocked]=useState(false);
 const [checks,setChecks]=useState<string>('pendente');
 const seq=useRef(0);
 const reason=getCrmInboxNavigationBlockReason({editingProfile:false,pendingChatDraftOrSend:false,attendanceWriting:false,actionFormOpen:!!mode,saleFlowOpen:false});
 const recovery=getCrmPendingActionRecovery(reason,mode);
 return <main><h1>Laboratório RR06 — exclusivamente sintético</h1>
 <button onClick={()=>void verifyPure().then(v=>setChecks(JSON.stringify(v))).catch(e=>setChecks('FALHA: '+e.message))}>Executar lógica isolada</button><pre data-testid="checks">{checks}</pre>
 <button onClick={()=>setRequest({mode:'outcome',id:++seq.current,contextKey:scope,presetResultCode:'CRM-RES-032'})}>Pré-seleção 032</button>
 <button onClick={()=>setRequest({mode:'snooze',id:++seq.current,contextKey:scope})}>Atalho concorrente</button>
 <button onClick={()=>setRequest({mode:'outcome',id:++seq.current,contextKey:'lab-z|conv-z',presetResultCode:'CRM-RES-032'})}>Solicitação de outro contato</button>
 <button onClick={()=>setScope(v=>v==='lab-a|conv-a'?'lab-b|conv-b':'lab-a|conv-a')}>Troca sintética</button>
 <button onClick={()=>setAllow(v=>!v)}>Alternar confirmação simulada</button>
 <button onClick={()=>setWriteBlocked(v=>!v)}>Alternar efeito incerto</button>
 {recovery&&<button onClick={()=>setReview(v=>v+1)}>{recovery.label}</button>}
 <output data-testid="scope">{scope}</output><pre data-testid="calls">{JSON.stringify(calls)}</pre>
 <AttendanceActionBar key={scope} contextKey={scope} taskContextTitle="Verificar resposta no WhatsApp" openModeRequest={request} onOpenModeRequestHandled={id=>setRequest(v=>v?.id===id?null:v)} onModeChange={setMode} formPortalTarget={portal} reviewRequest={review} writeBlocked={writeBlocked}
 onOutcome={async(code,date,key,origin)=>{setCalls(v=>[...v,JSON.stringify({code,date,key,origin})]);await new Promise(r=>setTimeout(r,250));return allow}}
 onSnooze={async when=>{setCalls(v=>[...v,'adiar:'+when]);await new Promise(r=>setTimeout(r,250));return allow}} />
 <div ref={setPortal} data-testid="portal"/>
 </main>;
}

const fixtureReply='Você prefere retirar ou receber?';
function fixtureAnalysis(code='CRM-RES-001'):CrmAssistantAnalysis {
 return {result:{code,label:code==='CRM-RES-022'?'Retorno combinado':'Interesse demonstrado',confidence:.92,reason:'Solicitação sintética',evidenceQuotes:['Quero comprar trufas']},nextAction:null,reply:normalizeReplyResponse({suggested_reply:fixtureReply}),postSale:null,repurchase:null};
}
function ReviewLab(){
 const [scope,setScope]=useState('lab-a|conv-a');
 const [revision,setRevision]=useState(0);
 const [analysis,setAnalysis]=useState<CrmAssistantAnalysis|null>(fixtureAnalysis());
 const [review,setReview]=useState(emptyCrmSuggestionReview);
 const [invalidated,setInvalidated]=useState(false);
 const [draft,setDraft]=useState('');
 const [attachment,setAttachment]=useState(false);
 const [request,setRequest]=useState<CrmAttendanceOpenRequest|null>(null);
 const [blocked,setBlocked]=useState(false);
 const [calls,setCalls]=useState<string[]>([]);
 const [sendCalls,setSendCalls]=useState<string[]>([]);
 const [windowOpen,setWindowOpen]=useState(true);
 const [optOut,setOptOut]=useState(false);
 const [mode,setMode]=useState<'outcome'|'snooze'|null>(null);
 const epochRef=useRef<CrmSuggestionEpoch|null>(null);
 const epoch=advanceCrmSuggestionEpoch(epochRef.current,JSON.stringify([scope,revision,windowOpen,optOut]));
 epochRef.current=epoch;
 const draftEpoch=useRef<CrmSuggestionEpoch|null>(null);
 const generation=useRef(0);
 const seq=useRef(0);
 const [readback,setReadback]=useState('nenhum');
 const [receiptTime,setReceiptTime]=useState(0);
 const [pending,setPending]=useState(false);
 const staleDraft=Boolean(draftEpoch.current&&draftEpoch.current!==epoch);
 const start=(code='CRM-RES-001')=>{generation.current++;setReview(emptyCrmSuggestionReview());setAnalysis(fixtureAnalysis(code));setInvalidated(false)};
 const invalidate=()=>{generation.current++;setRevision(v=>v+1);setAnalysis(null);setInvalidated(true);setPending(false)};
 const changeScope=()=>{invalidate();setScope(v=>v==='lab-a|conv-a'?'lab-b|conv-b':'lab-a|conv-a');setDraft('');draftEpoch.current=null;setAttachment(false)};
 const defer=()=>{const gen=++generation.current;const original=epoch;setAnalysis(null);setPending(true);setTimeout(()=>{if(generation.current!==gen||epochRef.current!==original)return;setAnalysis(fixtureAnalysis());setReview(emptyCrmSuggestionReview());setPending(false)},300)};
 const doResult=(code:string)=>{const gen=generation.current;setRequest({id:++seq.current,mode:'outcome',contextKey:scope,presetResultCode:code,suggestionReview:createCrmSuggestionHandoff({contextCurrent:()=>epochRef.current===epoch,analysisCurrent:()=>generation.current===gen,accepted:()=>setReview(v=>decideCrmSuggestion(v,'result','prepared'))})})};
 const doReply=(reply:string)=>{const d=getCrmDraftPreparationDecision({text:draft,attachment,sending:false},reply);if(d==='blocked'||(d==='confirm_replace'&&!window.confirm('Substituir rascunho?')))return;draftEpoch.current=epoch;setDraft(reply);setReview(v=>decideCrmSuggestion(v,'reply','prepared'))};
 return <main><h1>S1.3 — componentes reais e portas sintéticas</h1>
 <button onClick={()=>start()}>Nova análise sintética</button><button onClick={()=>start('CRM-RES-022')}>Análise retorno 022</button>
 <button onClick={()=>{generation.current++;setReview(emptyCrmSuggestionReview());setInvalidated(false);setAnalysis({result:{code:null,label:null,tentativeCode:'CRM-RES-001',tentativeLabel:'Interesse demonstrado',confidence:.3,reason:'Contexto insuficiente',evidenceQuotes:[]},nextAction:null,reply:normalizeReplyResponse({suggested_reply:null,reason:'Falta fato'}),postSale:null,repurchase:null})}}>Contexto insuficiente</button>
 <button onClick={invalidate}>Editar mensagem mesmo ID</button><button onClick={changeScope}>Trocar contato S1</button><button onClick={defer}>Análise demorada</button>
 <button onClick={()=>setAttachment(v=>!v)}>Alternar anexo sintético</button>
 <button onClick={()=>{invalidate();setWindowOpen(v=>!v)}}>Alternar janela</button><button onClick={()=>{invalidate();setOptOut(v=>!v)}}>Alternar opt-out</button>
 <button onClick={()=>setBlocked(v=>!v)}>Alternar bloqueio S1</button>
 <output data-testid="review-scope">{scope}</output><output data-testid="review-mode">{mode??'livre'}</output><output data-testid="attachment">{String(attachment)}</output><pre data-testid="review-calls">{JSON.stringify(calls)}</pre><pre data-testid="send-calls">{JSON.stringify(sendCalls)}</pre>
 <CrmAssistantCard analyzing={pending} analysis={analysis} error={false} invalidated={invalidated} review={review} onRejectSuggestion={kind=>setReview(v=>decideCrmSuggestion(v,kind,'rejected'))} onUseResult={doResult} onUseReply={doReply} onDismiss={()=>{generation.current++;setAnalysis(null);setInvalidated(false)}} onRetry={()=>start()}/>
 <textarea aria-label="Rascunho sintético" value={draft} onChange={ev=>setDraft(ev.target.value)}/>
 {staleDraft&&<button onClick={()=>{draftEpoch.current=null;setDraft(v=>v+'')}}>Manter texto revisado</button>}
 <button disabled={!draft.trim()||staleDraft||!windowOpen||optOut} onClick={()=>setSendCalls(v=>[...v,draft])}>Confirmar envio simulado</button>
 <AttendanceActionBar key={scope} contextKey={scope} writeBlocked={blocked} openModeRequest={request} onModeChange={setMode} onOpenModeRequestHandled={id=>setRequest(v=>v?.id===id?null:v)}
 onOutcome={async(code,date,key,origin)=>{const started=performance.now();setCalls(v=>[...v,JSON.stringify({code,date,key,origin})]);setReadback('leitura pendente');await new Promise(r=>setTimeout(r,75));setReceiptTime(Math.round(performance.now()-started));setReadback('confirmado simulado');return true}}
 onSnooze={async()=>{throw Error('S1 fixture should not snooze')}}/>
 <output data-testid="readback">{readback}</output><output data-testid="receipt-time">{receiptTime}</output>
 </main>
}

// R04: componente real, escritor e releitura controlados e exclusivamente sintéticos.
function ReceiptLab(){
 const [mode,setMode]=useState<'outcome'|'snooze'|null>(null);
 const [phase,setPhase]=useState('idle');
 const [busy,setBusy]=useState(false);
 const [fail,setFail]=useState(false);
 const [calls,setCalls]=useState(0);
 const release=useRef<(()=>void)|null>(null);
 const run=async(onPersisted?:()=>void)=>{
   setCalls(n=>n+1);setBusy(true);
   if(fail){setPhase('uncertain');setBusy(false);return false;}
   onPersisted?.();setPhase('reading');
   await new Promise<void>(resolve=>{release.current=resolve});
   release.current=null;setPhase('confirmed');setBusy(false);return true;
 };
 return <main>
 <button onClick={()=>setFail(true)}>Simular falha</button>
 <button onClick={()=>release.current?.()}>Conferir leitura simulada</button>
 <output data-testid="phase">{phase}</output><output data-testid="mode">{mode??'closed'}</output><output data-testid="count">{calls}</output>
 <AttendanceActionBar contextKey="receipt|conv" busy={busy} writeBlocked={phase==='reading'||phase==='uncertain'} onModeChange={setMode}
 onOutcome={async(_code,_date,_key,_origin,onPersisted)=>run(onPersisted)}
 onSnooze={async(_when,onPersisted)=>run(onPersisted)}/>
 </main>;
}
createRoot(document.getElementById('root')!).render(location.search.includes('r4=1')?<ReceiptLab/>:location.search.includes('s1=1')?<ReviewLab/>:<Lab/>);
