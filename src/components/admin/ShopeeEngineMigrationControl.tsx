import { useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Account = {
 id: string; name: string; mode: string; generation: number | null;
 cutover_receipt_id: string | null; cutover_receipt_expires_at: string | null;
 pending_orders: number; open_refresh: number; open_ship: number; open_label: number;
 lease_present: boolean; halted: boolean; enabled: boolean | null; paused: boolean | null;
};
const evidencePattern = /^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]{0,299}$/;
const migrationEnabled = import.meta.env.VITE_SHOPEE_U03_ADMIN_WRITES_ENABLED === 'true';

export function ShopeeEngineMigrationControl({account:a,onRecorded}:{account:Account;onRecorded:()=>void}) {
 const {user,appUser}=useAuth();
 const [evidence,setEvidence]=useState('');
 const [confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false);
 const [uncertain,setUncertain]=useState(false);
 const [notice,setNotice]=useState('');
 const lock=useRef(false);
 const admin=!!user && appUser?.is_active===true && appUser.auth_user_id===user.id && (appUser.role??'').trim().toUpperCase()==='ADMINISTRADOR';
 const starting=a.mode==='legacy'&&a.generation===0;
 const finishing=a.mode==='transitioning'&&Number.isSafeInteger(a.generation)&&a.generation!>0;
 const drained=a.lease_present===false&&a.halted===false&&a.pending_orders===0&&a.open_refresh===0&&a.open_ship===0&&a.open_label===0;
 const receiptValid=!!a.cutover_receipt_id&&Date.parse(a.cutover_receipt_expires_at??'')>Date.now();
 const canSubmit=admin&&migrationEnabled&&(starting||(finishing&&drained&&receiptValid&&a.enabled===true&&a.paused===false));
 async function submit(){
  if(!canSubmit||!user||!confirmed||!evidencePattern.test(evidence)||uncertain||lock.current)return;
  if(finishing&&Date.parse(a.cutover_receipt_expires_at??'')<=Date.now()){setNotice('Recibo expirado. Consulte o Core.');return;}
  lock.current=true;setBusy(true);setConfirmed(false);
  const request=crypto.randomUUID();let dispatched=false;
  try{
   const session=await supabase.auth.getUser();
   if(session.error||session.data.user?.id!==user.id)throw Error('session');
   const rpc=supabase.rpc.bind(supabase) as unknown as (name:'begin_shopee_engine_transition'|'finish_shopee_engine_transition',args:Record<string,unknown>)=>Promise<{data:unknown;error:unknown}>;
   const args={p_account:a.id,p_expected_generation:a.generation,p_request:request,p_evidence:evidence};
   dispatched=true;
   const {data,error}=await rpc(starting?'begin_shopee_engine_transition':'finish_shopee_engine_transition',starting?args:{...args,p_receipt:a.cutover_receipt_id});
   if(error)throw error;
   const result=data as {status?:string;generation?:number}|null;
   if(!result||!['recorded','already_recorded'].includes(result.status??'')||result.generation!==(a.generation??-1)+1){
    setUncertain(true);setNotice('Não confirmado: '+(result?.status??'resposta desconhecida')+'. Protocolo '+request+'. Consulte o Core antes de repetir.');return;
   }
   onRecorded();
  }catch{
   if(dispatched){setUncertain(true);setNotice('Resultado incerto. Não repetir. Protocolo '+request);}
   else setNotice('Sessão não validada; nenhuma solicitação enviada.');
  }finally{lock.current=false;setBusy(false);}
 }
 if(!admin||(!starting&&!finishing))return null;
 return <div className="border-t pt-2 space-y-2 text-xs">
  <p>Fila pendente: {a.pending_orders} · Envios em aberto: {a.open_ship} · Etiquetas em aberto: {a.open_label} · OAuth em aberto: {a.open_refresh}</p>
  {finishing&&<p>Recibo independente: {receiptValid?'Disponível até '+new Date(a.cutover_receipt_expires_at!).toLocaleString('pt-BR'):'Não disponível ou expirado'}. A autorização é conferida novamente pelo Core.</p>}
  {!migrationEnabled ? <p className="text-muted-foreground">Migração desabilitada nesta versão.</p> :
   <details><summary className="cursor-pointer font-medium">{starting?'Iniciar transição controlada':'Finalizar transição para D11'}</summary>
    <div className="mt-2 space-y-2">
     <p>{starting?'A transição bloqueia novos efeitos pelos motores; não comprova a drenagem das rotas antigas.':'A finalização admite a conta no motor universal. Exige recibo independente e política vigente.'}</p>
     <label className="block">Referência da decisão
      <Input value={evidence} maxLength={300} disabled={busy||uncertain||!canSubmit} onChange={e=>{setEvidence(e.target.value);setConfirmed(false);}}/>
     </label>
     <label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} disabled={busy||uncertain||!canSubmit} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo esta ação exclusivamente para {a.name}, geração {a.generation}.</label>
     <Button type="button" disabled={!canSubmit||busy||uncertain||!confirmed||!evidencePattern.test(evidence)} onClick={()=>void submit()}>{busy?'Registrando…':starting?'Registrar início':'Registrar finalização'}</Button>
    </div>
   </details>}
  {notice&&<p role="status" className="break-words">{notice}</p>}
 </div>;
}
