import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { CRM_PRIVATE_DOCUMENT_PILOT_ENABLED, createCrmPrivateReviewTransport, type CrmPrivateReviewScope } from '@/lib/crm/privateDocumentPilot';

import { createHistoricalDocumentTransport, verifyHistoricalScope } from '@/lib/crm/historicalDocumentReview';
import { projectCrmDocumentEvidence, type CrmDocumentEvidenceChange } from '@/lib/crm/privateDocumentAssistantEvidence';

type MountedReview = { destroy:()=>void; hide:()=>void };

// Integration point only. No assets, endpoint calls, or UI when hard-off.
// Production activation requires a separate P4 decision and server authorization.
export function CrmPrivateDocumentPilot({contactId,conversationId,messageId,onDocumentEvidenceChange,entryPoint='profile',fallback,historical=false,imageHint=false}:CrmPrivateReviewScope & {onDocumentEvidenceChange?: CrmDocumentEvidenceChange;entryPoint?: 'profile'|'conversation';fallback?: ReactNode;historical?: boolean;imageHint?: boolean}) {
  const evidenceCallback=useRef(onDocumentEvidenceChange);
  evidenceCallback.current=onDocumentEvidenceChange;
  const inConversation=entryPoint==='conversation'||historical;
  const [attempt,setAttempt]=useState(0);
  const [lookup,setLookup]=useState<'idle'|'checking'|'unavailable'|'ready'>('idle');
  const root=useRef<HTMLDivElement>(null);
  const [open,setOpen]=useState(false);
  const [available,setAvailable]=useState(false);
  const [error,setError]=useState(false);
  const [contextVersion,setContextVersion]=useState(0);
  const mounted=useRef<MountedReview|null>(null);
  const context=useRef<Awaited<ReturnType<ReturnType<typeof createCrmPrivateReviewTransport>['resolve']>>>(null);
  const transport=useRef<ReturnType<typeof createCrmPrivateReviewTransport>|null>(null);
  useEffect(()=>{
    if(!CRM_PRIVATE_DOCUMENT_PILOT_ENABLED||(inConversation&&attempt===0))return;
    const ctl=new AbortController();
    setAvailable(false);setOpen(false);setError(false);setLookup('checking');context.current=null;
    const scope={contactId,conversationId,messageId};
    const api=historical?createHistoricalDocumentTransport({projectUrl:import.meta.env.VITE_SUPABASE_URL,scope,verify:(s,signal)=>verifyHistoricalScope(s,signal,{
      getActor:async()=>{const {data,error}=await supabase.auth.getUser();return error?null:data.user?.id??null},
      readConversation:async(s,signal)=>{
        const {data,error}=await supabase.from('service_conversations').select('id,contact_id,channel').eq('id',s.conversationId).eq('contact_id',s.contactId).eq('channel','whatsapp').abortSignal(signal).maybeSingle();
        return !error&&!!data;
      },
      readMessage:async(s,signal)=>{
        const {data,error}=await supabase.from('service_messages').select('sender,message_type,media_url,media_mime_type').eq('id',s.messageId).eq('conversation_id',s.conversationId).eq('sender','customer').abortSignal(signal).maybeSingle();
        return error?null:data;
      },
      getSessionActor:async()=>{const {data,error}=await supabase.auth.getSession();return error?null:data.session?.user.id??null}
    })}):createCrmPrivateReviewTransport({enabled:true,projectUrl:import.meta.env.VITE_SUPABASE_URL,publishableKey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,getToken:async()=>{
      const {data,error}=await supabase.auth.getSession();return error?null:data.session?.access_token??null;
    }});
    transport.current=api;
    void api.resolve(scope,ctl.signal).then(value=>{
      if(ctl.signal.aborted)return;
      if(!value){setLookup('unavailable');return;}
      context.current=value;setAvailable(true);setLookup('ready');setContextVersion(v=>v+1);
      if(inConversation)setOpen(true);
    }).catch(()=>{if(!ctl.signal.aborted)setLookup('unavailable')});
    const {data:{subscription}}=supabase.auth.onAuthStateChange(event=>{
      if(event==='SIGNED_OUT'){ctl.abort();mounted.current?.destroy();mounted.current=null;context.current=null;setOpen(false);setAvailable(false);setLookup('unavailable')}
    });
    return ()=>{ctl.abort();subscription.unsubscribe();mounted.current?.destroy();mounted.current=null;context.current=null;transport.current=null};
  },[contactId,conversationId,messageId,inConversation,attempt,historical]);
  useEffect(()=>{
    if(!CRM_PRIVATE_DOCUMENT_PILOT_ENABLED||!available||!root.current||!context.current||!transport.current)return;
    const ctl=new AbortController(),host=root.current,ctx=context.current,api=transport.current;
    setError(false);
    // Fixed same-origin package path. Never import an address from an attachment.
    const path='/crm-ocr-v1/panel-entry.mjs';
    void import(/* @vite-ignore */ path).then(module=>{
      if(ctl.signal.aborted)return;
      const mount=historical?module.mountHistoricalDocumentReview:module.mountPilotDocumentReview;
      mounted.current=mount(host,ctx,api,evidenceCallback.current ? (result:unknown)=>{
        const evidence=result===null?null:projectCrmDocumentEvidence(ctx,result,historical?'historical_reference':'private_asset');
        evidenceCallback.current?.({contactId,conversationId,messageId},evidence);
      }:undefined,imageHint,(result:unknown)=>projectCrmDocumentEvidence(ctx,result,historical?'historical_reference':'private_asset')?.quoteRows?.length??0);
    }).catch(()=>{if(!ctl.signal.aborted)setError(true)});
    return ()=>{ctl.abort();mounted.current?.destroy();mounted.current=null;host.replaceChildren()};
  },[available,contextVersion,contactId,conversationId,messageId,historical,imageHint]);
  if(!CRM_PRIVATE_DOCUMENT_PILOT_ENABLED)return null;
  if(!available){
    if(!inConversation)return null;
    return <div className="space-y-1.5 rounded border bg-background p-2 text-xs whitespace-normal">
      <p>{historical?(lookup==='unavailable'?'Referência histórica indisponível ou acesso não confirmado.':'Anexo histórico · referência existente a conferir.'):(lookup==='unavailable'?'Arquivo não disponível para análise privada nesta sessão.':'Anexo recebido · disponibilidade privada a consultar.')}</p>
      <Button type="button" size="sm" variant="outline" disabled={lookup==='checking'} onClick={()=>setAttempt(n=>n+1)}>{lookup==='checking'?'Consultando…':lookup==='unavailable'?'Tentar novamente':historical?'Analisar anexo histórico':'Visualizar ou analisar'}</Button>
      {lookup==='unavailable'&&fallback}
    </div>;
  }
  return <div className="mt-2 space-y-2 whitespace-normal">
    {inConversation&&<p className="text-xs font-medium text-foreground">{historical?'Referência histórica localizada · não é arquivo privado':'Documento privado localizado'}</p>}
    <Button type="button" size="sm" variant="outline" onClick={()=>{if(open)mounted.current?.hide();setOpen(!open)}}>{open?(historical?'Fechar análise histórica':'Fechar análise privada'):inConversation?'Analisar documento':'Analisar documento privado'}</Button>
    <div ref={root} hidden={!open} className="space-y-2"/>
    {error&&<p role="alert">Análise indisponível. Nenhum dado foi salvo.</p>}
  </div>;
}
