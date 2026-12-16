import {useEffect,useRef,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {signedCents} from '@/lib/financial/personalBankImport';
import {compositeEnabled,compositeGroup,compositeReceipt,type CompositeEvidence} from '@/lib/financial/personalComposite';
type Account={id:string;name:string;type:string;balance:number};
const db=supabase as any;
const money=(c:number)=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export function PersonalCompositeHistory({contextId,accounts,refreshing,revision,onDone}:{contextId:string;accounts:readonly Account[];refreshing:boolean;revision:number;onDone:(id:string)=>void}){
 const [rows,setRows]=useState<CompositeEvidence[]>([]),[total,setTotal]=useState(0),[offset,setOffset]=useState(0),[enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[chosen,setChosen]=useState(''),[reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false),[reload,setReload]=useState(0);
 const epoch=useRef(0),running=useRef(false);
 useEffect(()=>{const e=++epoch.current;setRows([]);setTotal(0);setEnabled(false);setChosen('');setReason('');setConfirmed(false);setNotice('');setBusy(true);
 db.rpc('fin_mc_composite_history_v1',{p_context:contextId,p_limit:50,p_offset:offset}).then(({data,error}:any)=>{if(e!==epoch.current)return;if(error||!compositeEnabled(data,contextId)||!Array.isArray(data.rows)||!Number.isSafeInteger(data.total)||data.total<0||data.offset!==offset||data.rows.length>50)throw Error('Histórico indisponível neste contexto.');
 const result=data.rows.map((x:CompositeEvidence)=>compositeGroup({...data,evidence:x},contextId,x.group_id));if(new Set(result.map((x:CompositeEvidence)=>x.group_id)).size!==result.length)throw Error('Histórico divergente.');setRows(result);setTotal(data.total);setEnabled(true);
 }).catch(()=>{if(e===epoch.current)setNotice('Histórico ainda indisponível ou não autorizado.');}).finally(()=>{if(e===epoch.current)setBusy(false);});return()=>{epoch.current++;};},[contextId,offset,revision,reload]);
 useEffect(()=>{const {data:{subscription}}=supabase.auth.onAuthStateChange(e=>{if(e==='SIGNED_OUT'||e==='SIGNED_IN'||e==='USER_UPDATED'){epoch.current++;running.current=false;setRows([]);setEnabled(false);setChosen('');setReason('');setConfirmed(false);setBusy(false);}});return()=>subscription.unsubscribe();},[]);
 const accountName=(id?:string)=>accounts.find(a=>a.id===id)?.name??'Conta não ativa';
 const target=rows.find(x=>x.group_id===chosen&&!x.reversed);
 async function reverse(){
  if(running.current||busy||refreshing||!enabled||!target||!confirmed||!reason.trim()||reason.trim().length>1000)return;
  const e=epoch.current;running.current=true;setBusy(true);setNotice('');
  try{
   const {data,error}=await db.rpc('fin_mc_reverse_composite_v1',{p_context:contextId,p_kind:target.kind,p_group:target.group_id,p_reason:reason.trim()});if(error)throw error;
   const receipt=compositeReceipt(data);if(receipt.group_id!==target.group_id||data.reversed!==true)throw Error('Recibo de reversão divergente.');
   const status=await db.rpc('fin_mc_composite_status_v1',{p_context:contextId,p_group:target.group_id});if(status.error)throw Error('Reversão retornou recibo, contraprova indisponível.');
   const evidence=compositeGroup(status.data,contextId,target.group_id);
   if(!evidence.reversed||evidence.kind!==target.kind||evidence.date!==target.date||signedCents(evidence.amount)!==signedCents(target.amount))throw Error('Evidência de reversão divergente.');
   if(!receipt.replayed){
    const pairs=target.kind==='card'?[[target.bank_id,data.bank_balance]]:[[target.from_id,data.from_balance],[target.to_id,data.to_balance]];
    for(const [id,balance] of pairs){const r=await db.from('financial_accounts').select('id,context_id,current_balance:current_balance::text').eq('context_id',contextId).eq('id',id).maybeSingle();if(r.error||r.data?.id!==id||r.data?.context_id!==contextId||signedCents(r.data.current_balance)!==signedCents(balance))throw Error('Saldo da reversão não confirmado; confira o histórico antes de repetir.');}
   }
   if(e===epoch.current){setRows(old=>old.map(x=>x.group_id===target.group_id?evidence:x));setChosen('');setReason('');setConfirmed(false);onDone(target.group_id);}
  }catch(err){if(e===epoch.current){setConfirmed(false);setNotice((err as {code?:string})?.code==='23514'?'Grupo com outras baixas ou alterações: revisão necessária.':err instanceof Error?err.message:'Operação não confirmada. Confira o histórico antes de repetir.');}}
  finally{running.current=false;if(e===epoch.current)setBusy(false);}
 }
 return <section className="mt-4 space-y-2 border-t pt-4"><h3 className="font-medium">Histórico de quitações e transferências</h3><p className="text-xs text-muted-foreground">A reversão corrige somente a escrituração do Painel Central. Não envia dinheiro nem cancela pagamento no banco.</p>
 {notice&&<p role="status" className="text-xs">{notice}</p>}{busy&&<p className="text-xs">Consultando ou processando…</p>}
 {enabled&&<><p className="text-xs">{total} grupos registrados · página {Math.floor(offset/50)+1}</p>{!rows.length&&!busy&&<p className="text-sm">Nenhum grupo nesta página.</p>}
 <div className="max-h-96 space-y-2 overflow-y-auto">{rows.map(x=><div key={x.group_id} className="rounded border p-2 text-xs"><strong>{x.kind==='card'?'Quitação de fatura':'Transferência própria'} · {money(signedCents(x.amount))}</strong><p>{x.date} · {x.kind==='card'?accountName(x.bank_id)+' → '+accountName(x.card_id):accountName(x.from_id)+' → '+accountName(x.to_id)}</p><p>{x.reversed?'Revertido · histórico preservado':'Registrado'}</p><p className="break-all text-muted-foreground">{x.group_id}</p>{!x.reversed&&<button type="button" className="underline" disabled={busy||refreshing} onClick={()=>{setChosen(x.group_id);setReason('');setConfirmed(false);}}>Revisar reversão</button>}</div>)}</div>
 <div className="flex gap-3 text-xs"><button type="button" disabled={busy||refreshing||offset===0} onClick={()=>setOffset(v=>Math.max(0,v-50))}>Anterior</button><button type="button" disabled={busy||refreshing||offset+50>=total} onClick={()=>setOffset(v=>v+50)}>Próxima</button></div>
 {target&&<div className="space-y-2 rounded border p-2 text-xs"><strong>Reverter {target.kind==='card'?'quitação':'transferência'} · {money(signedCents(target.amount))}</strong><label className="block">Motivo obrigatório<textarea className="block w-full rounded border bg-background p-1" value={reason} maxLength={1000} disabled={busy||refreshing} onChange={e=>{setReason(e.target.value);setConfirmed(false);}}/></label><label className="block"><input type="checkbox" checked={confirmed} disabled={busy||refreshing||!reason.trim()} onChange={e=>setConfirmed(e.target.checked)}/> Conferi o grupo e autorizo corrigir seu registro financeiro integralmente.</label><button type="button" className="rounded border px-2 py-1 disabled:opacity-50" disabled={busy||refreshing||!confirmed||!reason.trim()} onClick={()=>void reverse()}>Confirmar reversão</button> <button type="button" disabled={busy||refreshing} onClick={()=>{setChosen('');setReason('');setConfirmed(false);}}>Cancelar</button></div>}</>}
 <button type="button" className="text-xs underline" disabled={busy||refreshing} onClick={()=>setReload(v=>v+1)}>Atualizar histórico</button></section>;
}
