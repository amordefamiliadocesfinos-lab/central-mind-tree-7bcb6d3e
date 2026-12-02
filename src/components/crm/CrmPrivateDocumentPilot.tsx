import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { CRM_PRIVATE_DOCUMENT_PILOT_ENABLED, createCrmPrivateReviewTransport, type CrmPrivateReviewScope } from '@/lib/crm/privateDocumentPilot';

import { projectCrmDocumentEvidence, type CrmDocumentEvidenceChange } from '@/lib/crm/privateDocumentAssistantEvidence';

type MountedReview = { destroy:()=>void };

// Integration point only. No assets, endpoint calls, or UI when hard-off.
// Production activation requires a separate P4 decision and server authorization.
export function CrmPrivateDocumentPilot({contactId,conversationId,messageId,onDocumentEvidenceChange}:CrmPrivateReviewScope & {onDocumentEvidenceChange?: CrmDocumentEvidenceChange}) {
  const evidenceCallback=useRef(onDocumentEvidenceChange);
  evidenceCallback.current=onDocumentEvidenceChange;
  const root=useRef<HTMLDivElement>(null);
  const [open,setOpen]=useState(false);
  const [available,setAvailable]=useState(false);
  const [error,setError]=useState(false);
  const [contextVersion,setContextVersion]=useState(0);
  const mounted=useRef<MountedReview|null>(null);
  const context=useRef<Awaited<ReturnType<ReturnType<typeof createCrmPrivateReviewTransport>['resolve']>>>(null);
  const transport=useRef<ReturnType<typeof createCrmPrivateReviewTransport>|null>(null);
  useEffect(()=>{
    if(!CRM_PRIVATE_DOCUMENT_PILOT_ENABLED)return;
    const ctl=new AbortController();
    setAvailable(false);setOpen(false);setError(false);context.current=null;
    const api=createCrmPrivateReviewTransport({enabled:true,projectUrl:import.meta.env.VITE_SUPABASE_URL,publishableKey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,getToken:async()=>{
      const {data,error}=await supabase.auth.getSession();return error?null:data.session?.access_token??null;
    }});
    transport.current=api;
    const scope={contactId,conversationId,messageId};
    void api.resolve(scope,ctl.signal).then(value=>{if(!ctl.signal.aborted&&value){context.current=value;setAvailable(true);setContextVersion(v=>v+1)}}).catch(()=>{});
    const {data:{subscription}}=supabase.auth.onAuthStateChange(event=>{
      if(event==='SIGNED_OUT'){ctl.abort();mounted.current?.destroy();mounted.current=null;context.current=null;setOpen(false);setAvailable(false)}
    });
    return ()=>{ctl.abort();subscription.unsubscribe();mounted.current?.destroy();mounted.current=null;context.current=null;transport.current=null};
  },[contactId,conversationId,messageId]);
  useEffect(()=>{
    if(!CRM_PRIVATE_DOCUMENT_PILOT_ENABLED||!open||!root.current||!context.current||!transport.current)return;
    const ctl=new AbortController(),host=root.current,ctx=context.current,api=transport.current;
    setError(false);
    // Fixed same-origin package path. Never import an address from an attachment.
    const path='/crm-ocr-v1/panel-entry.mjs';
    void import(/* @vite-ignore */ path).then(module=>{
      if(ctl.signal.aborted)return;
      mounted.current=module.mountPilotDocumentReview(host,ctx,api,evidenceCallback.current ? (result:unknown)=>{
        const evidence=result===null?null:projectCrmDocumentEvidence(ctx,result);
        evidenceCallback.current?.({contactId,conversationId,messageId},evidence);
      }:undefined);
    }).catch(()=>{if(!ctl.signal.aborted)setError(true)});
    return ()=>{ctl.abort();mounted.current?.destroy();mounted.current=null;host.replaceChildren()};
  },[open,contextVersion,contactId,conversationId,messageId]);
  if(!CRM_PRIVATE_DOCUMENT_PILOT_ENABLED||!available)return null;
  return <div className="mt-2 space-y-2">
    <Button type="button" size="sm" variant="outline" onClick={()=>setOpen(v=>!v)}>{open?'Fechar análise privada':'Analisar documento privado'}</Button>
    {open&&<div ref={root} className="space-y-2"/>}
    {error&&<p role="alert">Análise indisponível. Nenhum dado foi salvo.</p>}
  </div>;
}
