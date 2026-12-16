import {useEffect,useRef,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {parseBankPreview,signedCents,type BankReview} from '@/lib/financial/personalBankImport';
import {reviewOwnTransferPairs} from '@/lib/financial/personalCardImport';
import {compositeEnabled,compositeGroup,compositeReceipt,verifyTransferGroup} from '@/lib/financial/personalComposite';
const db=supabase as any;
type Account={id:string;name:string;type:string;balance:number};
type Source={account:string;name:string;fileType:'csv'|'ofx'|'pdf';digest:string;rows:BankReview[]};
export function PersonalTransferReview({contextId,accounts,refreshing,onDone}:{contextId:string;accounts:readonly Account[];refreshing:boolean;onDone:(groupId:string)=>void}){
 const banks=accounts.filter(a=>a.type==='banco');
 const [from,setFrom]=useState(''),[to,setTo]=useState(''),[out,setOut]=useState<Source|null>(null),[incoming,setIncoming]=useState<Source|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [enabled,setEnabled]=useState(false),[confirmed,setConfirmed]=useState(''),[processed,setProcessed]=useState<string[]>([]);
 useEffect(()=>{let live=true;db.rpc('fin_mc_composite_status_v1',{p_context:contextId}).then(({data,error}:any)=>{if(live)setEnabled(!error&&compositeEnabled(data,contextId));}).catch(()=>{if(live)setEnabled(false);});return()=>{live=false;};},[contextId]);
 const epoch=useRef(0),running=useRef(false),inputOut=useRef<HTMLInputElement>(null),inputIn=useRef<HTMLInputElement>(null);
 function clear(){epoch.current++;running.current=false;setBusy(false);setOut(null);setIncoming(null);setNotice('');setConfirmed('');setProcessed([]);if(inputOut.current)inputOut.current.value='';if(inputIn.current)inputIn.current.value='';}
 useEffect(()=>{const {data:{subscription}}=supabase.auth.onAuthStateChange(e=>{if(e==='SIGNED_IN'||e==='SIGNED_OUT'||e==='USER_UPDATED'){clear();setFrom('');setTo('');setEnabled(false);}});return()=>{epoch.current++;subscription.unsubscribe();};},[]);
 const valid=!!from&&!!to&&from!==to&&banks.some(a=>a.id===from)&&banks.some(a=>a.id===to);
 async function load(file:File,side:'out'|'in'){
  if(running.current||refreshing||!valid)return;const e=++epoch.current;running.current=true;setBusy(true);setNotice('');setConfirmed('');setProcessed([]);if(side==='out')setOut(null);else setIncoming(null);
  try{const ext=file.name.split('.').pop()?.toLowerCase();if((ext!=='csv'&&ext!=='ofx'&&ext!=='pdf')||file.size>5*1024*1024)throw Error('Use CSV revisado, OFX bancário ou PDF digital reconhecido de até 5 MB.');
   const bytes=await file.arrayBuffer(),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
   const p=ext==='pdf'?await (await import('@/lib/financial/readPersonalPdf')).readPersonalPdf(bytes,'bank'):parseBankPreview(new TextDecoder('utf-8',{fatal:true}).decode(bytes),ext);
   if(e!==epoch.current)return;
   const source:Source={account:side==='out'?from:to,name:file.name,fileType:ext,digest,rows:p.rows};if(side==='out')setOut(source);else setIncoming(source);
  }catch(err){if(e===epoch.current)setNotice(err instanceof Error?err.message:'Arquivo inválido.');}finally{if(e===epoch.current){running.current=false;setBusy(false);}}
 }
 const ready=valid&&out?.account===from&&incoming?.account===to;
 const pairs=ready?reviewOwnTransferPairs(from,to,out.rows,incoming.rows):[];
 async function commit(g:(typeof pairs)[number]){
  const key=g.date+':'+g.cents;
  if(running.current||refreshing||!enabled||!ready||!out||!incoming||out.digest===incoming.digest||!g.unique||confirmed!==key||processed.includes(key))return;
  const e=epoch.current,a=g.out[0],b=g.in[0];running.current=true;setBusy(true);setNotice('');
  try{
   const {data,error}=await db.rpc('fin_mc_own_transfer_v1',{p_context:contextId,p_from:from,p_to:to,p_out_name:out.name,p_out_type:out.fileType,p_out_digest:out.digest,p_in_name:incoming.name,p_in_type:incoming.fileType,p_in_digest:incoming.digest,p_out:a.fact,p_in:b.fact});
   if(error)throw error;const r=compositeReceipt(data),fromBalance=signedCents(r.from_balance),toBalance=signedCents(r.to_balance);
   const [status,left,right]=await Promise.all([db.rpc('fin_mc_composite_status_v1',{p_context:contextId,p_group:r.group_id}),db.from('financial_accounts').select('id,context_id,current_balance:current_balance::text').eq('context_id',contextId).eq('id',from).maybeSingle(),db.from('financial_accounts').select('id,context_id,current_balance:current_balance::text').eq('context_id',contextId).eq('id',to).maybeSingle()]);
   if(status.error||left.error||right.error||left.data?.id!==from||right.data?.id!==to||left.data?.context_id!==contextId||right.data?.context_id!==contextId||signedCents(left.data.current_balance)!==fromBalance||signedCents(right.data.current_balance)!==toBalance)throw Error('Recibo recebido, contraprova não confirmada. Confira antes de repetir.');
   verifyTransferGroup(compositeGroup(status.data,contextId,r.group_id),from,to,a,b);
   if(e===epoch.current){setProcessed(p=>[...p,key]);setConfirmed('');setNotice('Transferência confirmada: '+r.group_id+(r.replayed?' (recibo existente)':''));onDone(r.group_id);}
  }catch(err){if(e===epoch.current){setConfirmed('');setNotice((err as {code?:string})?.code==='23505'?'Possível duplicidade ou par já registrado. Confira o histórico.':err instanceof Error?err.message:'Operação não confirmada. Preserve os arquivos e confira antes de repetir.');}}
  finally{if(e===epoch.current){running.current=false;setBusy(false);}}
 }
 const money=(c:number)=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 return <section className="mt-4 space-y-3 border-t pt-4"><h3 className="font-medium">Conferir transferências entre contas próprias</h3><p className="text-xs text-muted-foreground">Compare saídas e entradas de mesmo valor e data em duas contas bancárias deste contexto. Correspondência não prova titularidade ou transferência; confira ambos os comprovantes.</p>
 {banks.length<2?<p className="text-sm">São necessárias duas contas bancárias no mesmo contexto para conferir os pares.</p>:<>
 <label className="block text-sm">Conta de origem<select className="mt-1 w-full rounded border bg-background p-2" value={from} disabled={busy||refreshing} onChange={e=>{clear();setFrom(e.target.value);if(e.target.value===to)setTo('');}}><option value="">Selecione</option>{banks.filter(a=>a.id!==to).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
 <label className="block text-sm">Conta de destino<select className="mt-1 w-full rounded border bg-background p-2" value={to} disabled={busy||refreshing} onChange={e=>{clear();setTo(e.target.value);}}><option value="">Selecione</option>{banks.filter(a=>a.id!==from).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
 <label className="block text-xs">Extrato de origem<input className="block" ref={inputOut} type="file" accept=".csv,.ofx,.pdf" disabled={busy||refreshing||!valid} onChange={e=>{const f=e.target.files?.[0];if(f)void load(f,'out');}}/></label>
 <label className="block text-xs">Extrato de destino<input className="block" ref={inputIn} type="file" accept=".csv,.ofx,.pdf" disabled={busy||refreshing||!valid} onChange={e=>{const f=e.target.files?.[0];if(f)void load(f,'in');}}/></label>
 {notice&&<p role="alert" className="text-sm">{notice}</p>}
 {ready&&<><p className="text-xs">{out.name} ↔ {incoming.name} · {pairs.length} grupos compatíveis.</p>{!pairs.length&&<p className="text-sm">Nenhum par exato encontrado. Não classifique automaticamente como receita ou despesa.</p>}<div className="max-h-80 space-y-2 overflow-y-auto">{pairs.map(g=><div key={g.date+':'+g.cents} className="rounded border p-2 text-xs"><strong>{g.date} · {money(g.cents)} · {g.unique?'Candidato único':'Ambíguo — revisão necessária'}</strong><p>Saídas ({g.out.length}):</p>{g.out.map(r=><p key={r.fact.external_id}>{r.fact.description} · {r.fact.external_id}</p>)}<p>Entradas ({g.in.length}):</p>{g.in.map(r=><p key={r.fact.external_id}>{r.fact.description} · {r.fact.external_id}</p>)}{g.unique&&<><p>Variação consolidada: R$ 0,00.</p>{processed.includes(g.date+':'+g.cents)?<p>Grupo confirmado nesta sessão.</p>:enabled&&out.digest!==incoming.digest?<><label className="block"><input type="checkbox" checked={confirmed===g.date+':'+g.cents} disabled={busy||refreshing} onChange={e=>setConfirmed(e.target.checked?g.date+':'+g.cents:'')}/> Conferi os dois extratos e a titularidade das contas.</label><button type="button" className="rounded border px-2 py-1 disabled:opacity-50" disabled={busy||refreshing||confirmed!==g.date+':'+g.cents} onClick={()=>void commit(g)}>Confirmar transferência</button></>:<p>Gravação indisponível: contrato não instalado ou arquivos idênticos.</p>}</>}</div>)}</div><p className="text-xs">Pares ambíguos não serão gravados. A gravação exige confirmação e contrato disponível.</p></>}
 </>}
 </section>;
}
