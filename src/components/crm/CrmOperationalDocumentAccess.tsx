import { useEffect, useRef, useState, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';

type Props={contactId:string;conversationId:string;contactName:string;onClose:()=>void};
type State={binding:'not_linked'|'protected'|'blocked';access:'active'|'none'|'revoked'|'expired_or_partial';valid_until:string|null;suggested_sender:string|null;can_revoke:boolean};
type Action='contact_access_status'|'activate_contact'|'revoke_contact_access';
export function CrmOperationalDocumentAccess({contactId,conversationId,contactName,onClose}:Props){
 const {appUser,session}=useAuth();
 const actor=session?.user.id,token=session?.access_token;
 const permitted=!!actor&&appUser?.auth_user_id===actor&&appUser.is_active&&appUser.access_model==='legacy'&&appUser.role?.trim().toUpperCase()==='ADMINISTRADOR';
 const [sender,setSender]=useState('');
 const [confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(true);
 const [state,setState]=useState<State|null>(null);
 const [message,setMessage]=useState('');
 const [revokeConfirm,setRevokeConfirm]=useState(false);
 const active=useRef<AbortController|null>(null);
 const call=useCallback(async(action:Action,extra:Record<string,unknown>,signal:AbortSignal)=>{
  if(!permitted||!token)throw Error('session');
  const base=new URL(import.meta.env.VITE_SUPABASE_URL);
  if(base.protocol!=='https:'||! /^[a-z0-9]+\.supabase\.co$/.test(base.hostname)||base.port||base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw Error('project');
  const response=await fetch(new URL('/functions/v1/crm-private-document-review',base),{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',signal,
   headers:{Authorization:'Bearer '+token,apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
   body:JSON.stringify({action,contact_id:contactId,conversation_id:conversationId,...extra})});
  if(action==='activate_contact'){await response.body?.cancel();if(response.status!==204)throw Error('denied');return null}
  if(!response.ok){await response.body?.cancel();throw Error('denied')}
  const data=await response.json() as State;
  if(!['not_linked','protected','blocked'].includes(data.binding)||!['active','none','revoked','expired_or_partial'].includes(data.access))throw Error('state');
  return data;
 },[permitted,token,contactId,conversationId]);
 const run=useCallback(async(action:Action,extra:Record<string,unknown>={})=>{
  if(active.current||!permitted)return;
  const ctl=new AbortController();active.current=ctl;setBusy(true);setMessage('');
  const timer=setTimeout(()=>ctl.abort(),20000);
  try{
   const result=await call(action,extra,ctl.signal);
   const next=action==='activate_contact'?await call('contact_access_status',{},ctl.signal):result;
   if(active.current!==ctl||ctl.signal.aborted)return;
   setState(next);setConfirmed(false);setRevokeConfirm(false);
   if(next?.suggested_sender)setSender(next.suggested_sender);
   if(action==='activate_contact')setMessage(next?.access==='active'?'Ativação confirmada.':'Ativação solicitada; confira a situação.');
   if(action==='revoke_contact_access')setMessage(next?.access==='revoked'?'Acesso revogado. A captura privada permanece protegida.':'Confira a situação do acesso.');
  }catch{if(active.current===ctl){setState(null);setMessage('Não foi possível confirmar a situação. Consulte novamente antes de alterar o acesso.');}}
  finally{clearTimeout(timer);if(active.current===ctl){active.current=null;setBusy(false)}}
 },[call,permitted]);
 useEffect(()=>{if(!permitted){setState(null);return;}void run('contact_access_status');return()=>{active.current?.abort();active.current=null}},[run,permitted]);
 if(!permitted)return null;
 const canActivate=!!state&&state.binding!=='blocked'&&(state.access==='none'||state.access==='expired_or_partial');
 const labels={active:'Acesso ativo',none:'Sem autorização',revoked:'Acesso revogado',expired_or_partial:'Acesso expirado ou parcial'};
 const bindingLabels={not_linked:'Ainda não vinculado',protected:'Captura privada vinculada',blocked:'Vínculo bloqueado'};
 return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose()}}><DialogContent className="max-w-md">
 <DialogHeader><DialogTitle>Gerenciar documentos privados</DialogTitle><DialogDescription>{contactName}. Situação do seu acesso documental neste atendimento.</DialogDescription></DialogHeader>
 <div className="space-y-3 text-sm">
 {busy&&<p role="status">Consultando ou atualizando acesso…</p>}
 {state&&<div className="space-y-1 rounded border p-3"><p className="font-semibold">{labels[state.access]}</p><p>{bindingLabels[state.binding]}</p>{state.valid_until&&<p>Validade: {new Date(state.valid_until).toLocaleString('pt-BR')}</p>}</div>}
 {canActivate&&<><label className="block space-y-1"><span>Remetente no WhatsApp oficial (inclua 55)</span><Input value={sender} onChange={e=>{setSender(e.target.value.replace(/\D/g,'').slice(0,13));setConfirmed(false)}} inputMode="numeric" disabled={busy} /></label>
 {state?.suggested_sender&&<p className="text-xs text-muted-foreground">Número sugerido pela correspondência do histórico. Confira no canal original.</p>}
 <label className="flex items-start gap-2"><Checkbox checked={confirmed} disabled={busy} onCheckedChange={v=>setConfirmed(v===true)}/><span>Conferi o remetente original e autorizo a finalidade documental.</span></label></>}
 {state?.can_revoke&&<label className="flex items-start gap-2"><Checkbox checked={revokeConfirm} disabled={busy} onCheckedChange={v=>setRevokeConfirm(v===true)}/><span>Confirmo a revogação do meu acesso de leitura e OCR neste contato. A revogação é definitiva nesta autorização; não exclui documentos nem desativa a captura privada.</span></label>}
 {state?.access==='revoked'&&<p className="text-xs text-muted-foreground">Não há reativação automática de autorização revogada.</p>}
 {message&&<p role="status" className="rounded border p-2">{message}</p>}
 </div><DialogFooter>
 <Button variant="outline" disabled={busy} onClick={onClose}>Fechar</Button>
 {!state&&!busy&&<Button onClick={()=>void run('contact_access_status')}>Consultar novamente</Button>}
 {canActivate&&<Button disabled={busy||!confirmed||!/^55[0-9]{10,11}$/.test(sender)} onClick={()=>void run('activate_contact',{sender_id:sender,confirmed:true})}>Ativar neste atendimento</Button>}
 {state?.can_revoke&&<Button variant="destructive" disabled={busy||!revokeConfirm} onClick={()=>void run('revoke_contact_access',{confirmed:true})}>Revogar meu acesso</Button>}
 </DialogFooter></DialogContent></Dialog>
}
