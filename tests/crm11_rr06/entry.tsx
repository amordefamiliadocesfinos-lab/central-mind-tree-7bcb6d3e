import React, { useState, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { AttendanceActionBar } from '../../src/components/crm/AttendanceActionBar';
import type { CrmAttendanceOpenRequest } from '../../src/lib/crm/resultRegistrationPresentation';
import { finalizeCrmWriteReceipt, listCrmSessionReceipts, type CrmWriteReceipt } from '../../src/lib/crm/attendanceCommandSafety';
import { getCrmInboxNavigationBlockReason, getCrmPendingActionRecovery } from '../../src/lib/crm/crmGlobalNavigation';
import { getPostSaleDeliveryReview, evaluatePostSaleApproach } from '../../src/lib/crm/postSaleApproach';
import { recentCommercialReferences } from '../../src/lib/crm/recentCommercialReference';
import { getCrmSocialContextReviewHint, getCrmSelectedContextReviewHint, shouldReadCrmContextReview, getCrmQueuePreviewReviewHint } from '../../src/lib/crm/socialEventReview';
import { createInboxReadQueue } from '../../src/lib/crm/inboxReadQueue';
import { projectCrmOperationalState } from '../../src/lib/crm/operationalProjection';
import { getCrmPriority } from '../../src/lib/crm/priority';
import { withOpenOccurrenceGuidance, guardPrematurePurchaseCommitment, normalizeReplyResponse } from '../../src/lib/crm/aiReplySuggestion';
import type { CrmAiContext } from '../../src/lib/crm/aiContext';
import { getMetaWindowPresentation, hasMetaWindowEvidenceMismatch, isMetaCustomerServiceWindowOpen } from '../../src/lib/crm/whatsappOperational';

import {advanceCrmSuggestionEpoch,decideCrmSuggestion,emptyCrmSuggestionReview,getCrmDraftPreparationDecision} from '../../src/lib/crm/suggestionReview';
import {resolveCrmAttendanceOpenRequest} from '../../src/lib/crm/resultRegistrationPresentation';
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
 const e1=advanceCrmSuggestionEpoch(null,'A'), e2=advanceCrmSuggestionEpoch(e1,'B'),e3=advanceCrmSuggestionEpoch(e2,'A');
 check(e1!==e3&&advanceCrmSuggestionEpoch(e3,'A')===e3,'S1.2 A-B-A');
 check(getCrmDraftPreparationDecision({text:'manual',attachment:false,sending:false},'novo')==='confirm_replace'&&getCrmDraftPreparationDecision({text:'',attachment:true,sending:false},'novo')==='blocked','S1.2 proteção rascunho/anexo');
 check(!resolveCrmAttendanceOpenRequest({request:{id:1,mode:'outcome',contextKey:'a',presetResultCode:'CRM-RES-001',suggestionReview:{isCurrent:()=>false,onAccepted:()=>{throw Error('stale')}}},contextKey:'a',activeMode:null,blocked:false}),'S1.2 handoff desatualizado recusado');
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
createRoot(document.getElementById('root')!).render(<Lab/>);
