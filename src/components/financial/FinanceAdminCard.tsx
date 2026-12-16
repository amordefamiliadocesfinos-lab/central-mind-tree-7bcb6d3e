import {useEffect,useRef,useState} from 'react';
import {ShieldCheck} from 'lucide-react';
import {supabase} from '@/integrations/supabase/client';
type Own={id:string;name:string;managed:boolean};
type Status={is_admin:boolean;own_contexts:Own[];managed_contexts:{id:string;name:string}[]};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const db=supabase as any;
async function rpc<T>(name:string,args:Record<string,unknown>={}):Promise<T>{const {data,error}=await db.rpc(name,args);if(error)throw error;return data as T;}
export function FinanceAdminCard({onChanged}:{onChanged:()=>void}){
 const [status,setStatus]=useState<Status|null>(null),[revision,setRevision]=useState(0),[holder,setHolder]=useState(''),[name,setName]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const epoch=useRef(0),working=useRef(false),request=useRef<{id:string;holder:string;name:string}|null>(null);
 useEffect(()=>{const {data:{subscription}}=supabase.auth.onAuthStateChange(e=>{if(e==='SIGNED_IN'||e==='SIGNED_OUT'||e==='USER_UPDATED'){epoch.current++;working.current=false;request.current=null;setStatus(null);setHolder('');setName('');setMessage('');setBusy(false);setRevision(v=>v+1);}});return ()=>{epoch.current++;subscription.unsubscribe();};},[]);
 useEffect(()=>{let live=true;const current=epoch.current;setStatus(null);rpc<Status>('fin_mc_admin_status_v1').then(s=>{if(!live||current!==epoch.current)return;if(typeof s?.is_admin!=='boolean'||!Array.isArray(s.own_contexts)||!Array.isArray(s.managed_contexts))throw Error('invalid status');setStatus(s);}).catch(()=>{if(live&&current===epoch.current)setMessage('Administração financeira não disponível nesta sessão.');});return ()=>{live=false;};},[revision]);
 const act=async(fn:()=>Promise<unknown>,success:string)=>{if(working.current||!status)return;const current=epoch.current;working.current=true;setBusy(true);setMessage('');try{await fn();if(current!==epoch.current)return;setMessage(success);setRevision(v=>v+1);onChanged();}catch{if(current===epoch.current){setMessage('Operação não confirmada. Confira o contexto e tente novamente.');setRevision(v=>v+1);}}finally{if(current===epoch.current){working.current=false;setBusy(false);}}};
 const provision=()=>{const clean=name.trim(),target=holder.trim();if(!uuid.test(target)||!clean||!status?.is_admin)return;if(!request.current||request.current.holder!==target||request.current.name!==clean)request.current={id:crypto.randomUUID(),holder:target,name:clean};const id=request.current.id;void act(async()=>{const result=await rpc<string>('fin_mc_admin_create_personal_v1',{p_id:id,p_holder:target,p_name:clean});if(result!==id)throw Error('invalid receipt');},'Contexto individual gerenciado criado. Selecione-o em Pessoal.');};
 const btn='rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-50';
 return <article className="rounded-xl border bg-card p-5 sm:col-span-2 space-y-3">
 <ShieldCheck className="h-7 w-7 text-primary" aria-hidden="true"/><h2 className="font-semibold">Administração financeira</h2>
 <p className="text-sm text-muted-foreground">A administração de contextos gerenciados não muda o titular, não concede acesso à conta bancária externa e não compartilha dados automaticamente com a família.</p>
 {message&&<p role="status" className="text-sm">{message}</p>}
 {!status?<button className={btn} onClick={()=>setRevision(v=>v+1)}>Consultar</button>:<>
 {status.is_admin&&<div className="space-y-2 rounded border p-3"><h3 className="font-medium">Criar contexto individual gerenciado</h3>
 <p className="text-xs text-muted-foreground">O titular indicado será proprietário do contexto, e a administração terá acesso às operações do Painel. Não substitui contextos existentes. O titular pode revogar a administração.</p>
 <label className="block text-sm">Código do titular autenticado<input className="w-full rounded border bg-background p-2" value={holder} onChange={e=>setHolder(e.target.value.trim())}/></label>
 <label className="block text-sm">Nome do contexto<input className="w-full rounded border bg-background p-2" maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label>
 <button className={btn} disabled={busy||!uuid.test(holder)||!name.trim()} onClick={provision}>Criar contexto gerenciado</button>
 <h3 className="text-sm font-medium">Contextos sob administração</h3>{status.managed_contexts.length===0?<p className="text-xs">Nenhum contexto gerenciado.</p>:status.managed_contexts.map(c=><p className="text-sm" key={c.id}>{c.name}</p>)}</div>}
 {status.own_contexts.map(c=><div className="rounded border p-3 space-y-2" key={c.id}><p className="text-sm font-medium">{c.name} · {c.managed?'Administração autorizada':'Administração externa não autorizada'}</p>
 <p className="text-xs text-muted-foreground">Autorizar dá acesso ao administrador financeiro designado para consultar e operar seus registros neste contexto. Não equivale a compartilhar com a família. Você pode retirar essa autorização.</p>
 <button className={btn} disabled={busy} onClick={()=>void act(()=>rpc('fin_mc_admin_grant_v1',{p_context:c.id,p_enable:!c.managed}),c.managed?'Administração revogada.':'Administração autorizada.')}>{c.managed?'Revogar administração':'Autorizar administração'}</button></div>)}
 <button className={btn} disabled={busy} onClick={()=>{setRevision(v=>v+1);onChanged();}}>Atualizar</button></>}
 </article>;
}
