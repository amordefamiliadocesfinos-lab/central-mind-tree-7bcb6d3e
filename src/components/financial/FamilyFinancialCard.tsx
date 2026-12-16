import { useEffect, useRef, useState } from 'react';
import { Users, Wallet, Landmark, ShieldCheck } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';

type Ctx={id:string;name:string;model:'personal'|'family';access_level:'owner'|'editor'|'viewer'};
type Share={family_id:string;personal_id:string};
type Access={actor_id:string;contexts:Ctx[];shares:Share[]};
type Invite={family_id:string;family_name:string;expires_at:string};
type Member={member_id:string;access_level:string;member_state:'active'|'invited'};
type Position={family_id:string;registered_cash:string;account_count:number;shared_personal_count:number};
const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const db=supabase as any;
async function rpc<T>(name:string,args:Record<string,unknown>={}):Promise<T>{
 const {data,error}=await db.rpc(name,args);
 if(error)throw error;
 return data as T;
}
export function FamilyFinancialCard({onContextChanged,contextId,positionOnly=false,onContextNameResolved}:{onContextChanged:()=>void;contextId?:string;positionOnly?:boolean;onContextNameResolved?:(name:string)=>void}){
 const [access,setAccess]=useState<Access|null>(null),[invites,setInvites]=useState<Invite[]>([]);
 const [family,setFamily]=useState(''),[position,setPosition]=useState<Position|null>(null),[members,setMembers]=useState<Member[]>([]);
 const [recipient,setRecipient]=useState(''),[name,setName]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const [revision,setRevision]=useState(0);
 const sessionEpoch=useRef(0),operation=useRef(false),creation=useRef<{id:string;name:string;model:string}|null>(null);
 useEffect(()=>{
  let active=true;
  const {data:{subscription}}=supabase.auth.onAuthStateChange(event=>{
   if(active&&(event==='SIGNED_IN'||event==='SIGNED_OUT'||event==='USER_UPDATED')){
    sessionEpoch.current++;operation.current=false;creation.current=null;
    setAccess(null);setInvites([]);setFamily('');setPosition(null);setMembers([]);setName('');setRecipient('');setMessage('');setBusy(false);setRevision(v=>v+1);
   }
  });
  return ()=>{active=false;sessionEpoch.current++;subscription.unsubscribe();};
 },[]);
 useEffect(()=>{
  let live=true;const epoch=sessionEpoch.current;
  setAccess(null);setInvites([]);setPosition(null);setMembers([]);
  Promise.all([rpc<Access>('fin_mc_family_access_v1'),rpc<Invite[]>('fin_mc_family_pending_invites_v1')]).then(([a,i])=>{
   if(!live||epoch!==sessionEpoch.current)return;
   if(!uuid.test(a?.actor_id)||!Array.isArray(a.contexts)||!Array.isArray(a.shares)||!Array.isArray(i))throw Error('invalid access');
   setAccess(a);setInvites(i);
   const fs=a.contexts.filter(c=>c.model==='family');
   setFamily(old=>contextId?(fs.some(c=>c.id===contextId)?contextId:''):(fs.some(c=>c.id===old)?old:fs.length===1?fs[0].id:''));
  }).catch(()=>{if(live&&epoch===sessionEpoch.current)setMessage('Não foi possível consultar a estrutura familiar autorizada.');});
  return ()=>{live=false;};
 },[revision,contextId]);
 const selected=access?.contexts.find(c=>c.id===family&&c.model==='family');
 useEffect(()=>{
  onContextNameResolved?.(positionOnly && contextId && selected?.id===contextId ? selected.name : '');
 },[positionOnly,contextId,selected?.id,selected?.name,onContextNameResolved]);
 useEffect(()=>{
  let live=true;const epoch=sessionEpoch.current;
  setPosition(null);setMembers([]);
  if(!selected)return ()=>{live=false;};
  Promise.all([rpc<Position>('fin_mc_family_cash_position_v1',{p_family:family}),selected.access_level==='owner'?rpc<Member[]>('fin_mc_family_members_v1',{p_family:family}):Promise.resolve([])]).then(([p,m])=>{
   if(!live||epoch!==sessionEpoch.current)return;
   if(p?.family_id!==family||typeof p.registered_cash!=='string'||!Number.isFinite(Number(p.registered_cash))||!Array.isArray(m))throw Error('invalid receipt');
   setPosition(p);setMembers(m);
  }).catch(()=>{if(live&&epoch===sessionEpoch.current)setMessage('Não foi possível confirmar a posição familiar.');});
  return ()=>{live=false;};
 },[family,access]);
 const act=async(fn:()=>Promise<unknown>,success:string,contextChanged=false)=>{
  if(operation.current||!access)return;
  const epoch=sessionEpoch.current;operation.current=true;setBusy(true);setMessage('');
  try{await fn();if(epoch!==sessionEpoch.current)return;setMessage(success);setRevision(v=>v+1);if(contextChanged)onContextChanged();}
  catch{if(epoch===sessionEpoch.current){setMessage('Operação não confirmada. Atualize e confira antes de repetir.');setRevision(v=>v+1);}}
  finally{if(epoch===sessionEpoch.current){operation.current=false;setBusy(false);}}
 };
 const create=(model:'personal'|'family')=>{
  const clean=name.trim();if(!clean)return;
  if(!creation.current||creation.current.name!==clean||creation.current.model!==model)creation.current={id:crypto.randomUUID(),name:clean,model};
  const id=creation.current.id;
  void act(async()=>{const result=await rpc<string>('fin_mc_create_private_context_v1',{p_id:id,p_name:clean,p_model:model});if(result!==id)throw Error('invalid receipt');},'Contexto criado. Confira a lista atualizada.',true);
 };
 const personals=access?.contexts.filter(c=>c.model==='personal'&&c.access_level==='owner')??[];
 const families=access?.contexts.filter(c=>c.model==='family')??[];
 const btn='rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-50';
 return <article className="min-w-0 space-y-3 rounded-[22px] border border-[#dce6f4] bg-white p-4 shadow-sm sm:col-span-2">
  <div className="flex items-center gap-3">
    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f0ebff] text-[#7152bc]"><Users className="h-5 w-5" aria-hidden="true"/></span>
    <h2 className="font-semibold text-[#233953]">{positionOnly?'Visão familiar autorizada':'Familiar'}</h2>
  </div>
  <p className="text-sm text-muted-foreground">Cada pessoa mantém seu contexto. Somente saldos expressamente compartilhados entram na visão familiar. Ao compartilhar, você autoriza a visualização do total pelos membros atuais e futuros até retirar o compartilhamento; contas e movimentações não são copiadas.</p>
  {message&&<p role="status" className="text-sm">{message}</p>}
  {!access?<button className={btn} onClick={()=>setRevision(v=>v+1)}>Consultar novamente</button>:<>
   {!positionOnly&&<label className="block text-xs">Seu código de convite (compartilhe com a pessoa de confiança)<input className="w-full rounded border bg-background p-2 text-xs" readOnly value={access.actor_id} onFocus={e=>e.target.select()}/></label>}
   {!positionOnly&&(!personals.length||!families.some(c=>c.access_level==='owner'))&&<div className="space-y-2 rounded border p-3">
    <label className="block text-sm">Nome do novo contexto<input className="w-full rounded border bg-background p-2" value={name} maxLength={120} onChange={e=>setName(e.target.value)}/></label>
    {!personals.length&&<button className={btn} disabled={busy||!name.trim()} onClick={()=>create('personal')}>Criar meu contexto individual</button>}
    {!families.some(c=>c.access_level==='owner')&&<button className={btn} disabled={busy||!name.trim()} onClick={()=>create('family')}>Criar contexto familiar</button>}
   </div>}
   {!positionOnly&&invites.map(i=><div className="rounded border p-3" key={i.family_id}><p className="text-sm">Convite: {i.family_name}</p><button className={btn} disabled={busy} onClick={()=>void act(()=>rpc('fin_mc_family_accept_v1',{p_family:i.family_id}),'Participação aceita. O seu saldo ainda não foi compartilhado.')}>Aceitar convite</button></div>)}
   {!positionOnly&&families.length>0&&<label className="block text-sm">Contexto familiar<select className="w-full rounded border bg-background p-2" value={family} disabled={busy} onChange={e=>{setPosition(null);setMembers([]);setFamily(e.target.value);}}><option value="">Selecione</option>{families.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
   {contextId&&!selected&&access&&<p role="alert" className="text-sm text-destructive">Contexto familiar não autorizado ou indisponível.</p>}
   {selected&&<>
    {position?<div className="space-y-3">
     <div className="rounded-xl bg-[#f4f8ff] p-3 text-xs text-[#496687]">Somente saldos expressamente compartilhados com a família. A posição registrada não é saldo bancário confirmado.</div>
     <div className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-2xl border border-[#dce6f4] bg-gradient-to-br from-white to-[#e8f3ff] p-4">
       <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e5f0ff] text-[#1976d2]"><Wallet className="h-5 w-5"/></span>
       <p className="mt-2 text-xs text-[#53687f]">Disponibilidade familiar registrada</p>
       <strong className="mt-1 block text-xl font-bold tabular-nums text-[#1f3047]">{money.format(Number(position.registered_cash))}</strong>
      </div>
      <div className="rounded-2xl border border-[#dce6f4] bg-gradient-to-br from-white to-[#f1ecff] p-4">
       <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f0ebff] text-[#7152bc]"><ShieldCheck className="h-5 w-5"/></span>
       <p className="mt-2 text-xs text-[#53687f]">Contextos compartilhados</p>
       <strong className="mt-1 block text-xl font-bold tabular-nums text-[#1f3047]">{position.shared_personal_count}</strong>
      </div>
      <div className="rounded-2xl border border-[#dce6f4] bg-gradient-to-br from-white to-[#e9f9f0] p-4">
       <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e3f8ec] text-[#168455]"><Landmark className="h-5 w-5"/></span>
       <p className="mt-2 text-xs text-[#53687f]">Contas bancárias e caixas</p>
       <strong className="mt-1 block text-xl font-bold tabular-nums text-[#1f3047]">{position.account_count}</strong>
      </div>
     </div>
    </div>:<p className="text-xs">Posição ainda não confirmada.</p>}
    {!positionOnly&&personals.map(p=>{const shared=access.shares.some(s=>s.family_id===family&&s.personal_id===p.id);return <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2"><span className="text-sm">{p.name} — {shared?'saldo compartilhado':'privado'}</span><button className={btn} disabled={busy} onClick={()=>void act(()=>rpc('fin_mc_family_share_cash_v1',{p_family:family,p_personal:p.id,p_enable:!shared}),shared?'Compartilhamento removido.':'Saldo compartilhado com os membros atuais e futuros da família.')}>{shared?'Retirar compartilhamento':'Compartilhar saldo'}</button></div>;})}
    {!positionOnly&&(selected.access_level==='owner'?<div className="space-y-2">
     <label className="block text-sm">Código de convite da pessoa<input className="w-full rounded border bg-background p-2" value={recipient} onChange={e=>setRecipient(e.target.value.trim())}/></label>
     <button className={btn} disabled={busy||!uuid.test(recipient)||recipient===access.actor_id} onClick={()=>void act(()=>rpc('fin_mc_family_invite_v1',{p_family:family,p_recipient:recipient}),'Convite registrado. A outra pessoa precisa aceitar.')}>Convidar</button>
     {members.map(m=><div className="flex flex-wrap gap-2 items-center text-xs" key={m.member_id}><span>{m.member_id===access.actor_id?'Você':m.member_id} · {m.member_state==='active'?'Ativo':'Convidado'}</span>{m.access_level!=='owner'&&<button className={btn} disabled={busy} onClick={()=>void act(()=>rpc('fin_mc_family_remove_v1',{p_family:family,p_member:m.member_id}),'Participação ou convite removido.')}>{m.member_state==='invited'?'Cancelar convite':'Remover membro'}</button>}</div>)}
    </div>:<button className={btn} disabled={busy} onClick={()=>void act(()=>rpc('fin_mc_family_remove_v1',{p_family:family,p_member:access.actor_id}),'Participação e compartilhamento encerrados.')}>Sair da família</button>)}
   </>}
   <button className={btn} disabled={busy} onClick={()=>setRevision(v=>v+1)}>Atualizar posição</button>
  </>}
 </article>;
}
