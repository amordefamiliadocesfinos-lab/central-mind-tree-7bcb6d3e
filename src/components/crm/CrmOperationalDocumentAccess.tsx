import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';

type Props = {contactId:string;conversationId:string;contactName:string;onClose:()=>void};

/** The server is the authority. The UI never writes grants or sender bindings directly. */
export function CrmOperationalDocumentAccess({contactId,conversationId,contactName,onClose}:Props){
 const {appUser,session}=useAuth();
 const [sender,setSender]=useState('');
 const [confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false);
 const [result,setResult]=useState<'idle'|'success'|'denied'|'unavailable'>('idle');
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort()},[]);
 const actor=session?.user.id;
 const permitted=!!actor&&appUser?.auth_user_id===actor&&appUser.is_active&&appUser.access_model==='legacy'&&appUser.role?.trim().toUpperCase()==='ADMINISTRADOR';
 useEffect(()=>{if(!permitted){active.current?.abort();onClose()}},[permitted,onClose]);
 async function activate(){
  if(!permitted||!session?.access_token||!confirmed||!/^55[0-9]{10,11}$/.test(sender)||active.current)return;
  const ctl=new AbortController();active.current=ctl;setBusy(true);setResult('idle');
  const timer=setTimeout(()=>{if(active.current===ctl){setResult('unavailable');ctl.abort()}},20000);
  try{
   const base=new URL(import.meta.env.VITE_SUPABASE_URL);
   if(base.protocol!=='https:'||! /^[a-z0-9]+\.supabase\.co$/.test(base.hostname)||base.port||base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw Error('project');
   const response=await fetch(new URL('/functions/v1/crm-private-document-review',base),{
    method:'POST',credentials:'omit',redirect:'error',cache:'no-store',signal:ctl.signal,
    headers:{Authorization:'Bearer '+session.access_token,apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({action:'activate_contact',contact_id:contactId,conversation_id:conversationId,sender_id:sender,confirmed:true})
   });
   await response.body?.cancel();
   if(!ctl.signal.aborted)setResult(response.status===204?'success':'denied');
  }catch{if(!ctl.signal.aborted)setResult('unavailable')}
  finally{clearTimeout(timer);if(active.current===ctl){active.current=null;setBusy(false)}}
 }
 if(!permitted)return null;
 return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose()}}>
  <DialogContent className="max-w-md">
   <DialogHeader><DialogTitle>Ativar documentos privados</DialogTitle>
    <DialogDescription>Atendimento: {contactName}. A ativação protege novos anexos deste vínculo e autoriza sua própria leitura e análise dentro da validade administrativa vigente.</DialogDescription>
   </DialogHeader>
   <div className="space-y-3 text-sm">
    <label className="block space-y-1"><span>Número exato do remetente no WhatsApp oficial (inclua 55)</span>
     <Input value={sender} onChange={e=>{setSender(e.target.value.replace(/\D/g,'').slice(0,13));setConfirmed(false);setResult('idle')}} inputMode="numeric" disabled={busy||result==='success'} placeholder="55..." />
    </label>
    <label className="flex items-start gap-2"><Checkbox checked={confirmed} disabled={busy||result==='success'} onCheckedChange={v=>setConfirmed(v===true)}/><span>Conferi o remetente na conversa original e autorizo a finalidade documental deste atendimento.</span></label>
    <p className="text-xs text-muted-foreground">Não recupera anexos que já estejam indisponíveis, não libera outros usuários e não registra vendas ou pagamentos.</p>
    {result==='success'&&<p role="status" className="rounded border p-2">Ativação confirmada. Novos documentos recebidos podem seguir o fluxo privado; arquivos já existentes permanecem em suas origens.</p>}
    {(result==='denied'||result==='unavailable')&&<p role="alert" className="rounded border p-2">Ativação não confirmada. Confira o vínculo, a sessão e a autorização administrativa vigente. Nenhum sucesso foi presumido.</p>}
   </div>
   <DialogFooter>
    <Button variant="outline" disabled={busy} onClick={onClose}>Fechar</Button>
    {result!=='success'&&<Button disabled={busy||!confirmed||!/^55[0-9]{10,11}$/.test(sender)} onClick={()=>void activate()}>{busy?'Ativando…':'Ativar neste atendimento'}</Button>}
   </DialogFooter>
  </DialogContent>
 </Dialog>
}
