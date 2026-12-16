import {useEffect,useRef,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {parseBankPreview,type BankReview} from '@/lib/financial/personalBankImport';
import {reviewOwnTransferPairs} from '@/lib/financial/personalCardImport';
type Account={id:string;name:string;type:string;balance:number};
type Source={account:string;name:string;rows:BankReview[]};
export function PersonalTransferReview({accounts,refreshing}:{accounts:readonly Account[];refreshing:boolean}){
 const banks=accounts.filter(a=>a.type==='banco');
 const [from,setFrom]=useState(''),[to,setTo]=useState(''),[out,setOut]=useState<Source|null>(null),[incoming,setIncoming]=useState<Source|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const epoch=useRef(0),running=useRef(false),inputOut=useRef<HTMLInputElement>(null),inputIn=useRef<HTMLInputElement>(null);
 function clear(){epoch.current++;running.current=false;setBusy(false);setOut(null);setIncoming(null);setNotice('');if(inputOut.current)inputOut.current.value='';if(inputIn.current)inputIn.current.value='';}
 useEffect(()=>{const {data:{subscription}}=supabase.auth.onAuthStateChange(e=>{if(e==='SIGNED_IN'||e==='SIGNED_OUT'||e==='USER_UPDATED'){clear();setFrom('');setTo('');}});return()=>{epoch.current++;subscription.unsubscribe();};},[]);
 const valid=!!from&&!!to&&from!==to&&banks.some(a=>a.id===from)&&banks.some(a=>a.id===to);
 async function load(file:File,side:'out'|'in'){
  if(running.current||refreshing||!valid)return;const e=++epoch.current;running.current=true;setBusy(true);setNotice('');if(side==='out')setOut(null);else setIncoming(null);
  try{const ext=file.name.split('.').pop()?.toLowerCase();if((ext!=='csv'&&ext!=='ofx')||file.size>5*1024*1024)throw Error('Use CSV revisado ou OFX bancário de até 5 MB.');
   const p=parseBankPreview(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()),ext);
   if(e!==epoch.current)return;
   const source={account:side==='out'?from:to,name:file.name,rows:p.rows};if(side==='out')setOut(source);else setIncoming(source);
  }catch(err){if(e===epoch.current)setNotice(err instanceof Error?err.message:'Arquivo inválido.');}finally{if(e===epoch.current){running.current=false;setBusy(false);}}
 }
 const ready=valid&&out?.account===from&&incoming?.account===to;
 const pairs=ready?reviewOwnTransferPairs(from,to,out.rows,incoming.rows):[];
 const money=(c:number)=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 return <section className="mt-4 space-y-3 border-t pt-4"><h3 className="font-medium">Conferir transferências entre contas próprias</h3><p className="text-xs text-muted-foreground">Prévia local, sem gravação. Compare saídas e entradas de mesmo valor e data em duas contas bancárias deste contexto. Correspondência não prova titularidade ou transferência; confira ambos os comprovantes.</p>
 {banks.length<2?<p className="text-sm">São necessárias duas contas bancárias no mesmo contexto para conferir os pares.</p>:<>
 <label className="block text-sm">Conta de origem<select className="mt-1 w-full rounded border bg-background p-2" value={from} disabled={busy||refreshing} onChange={e=>{clear();setFrom(e.target.value);if(e.target.value===to)setTo('');}}><option value="">Selecione</option>{banks.filter(a=>a.id!==to).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
 <label className="block text-sm">Conta de destino<select className="mt-1 w-full rounded border bg-background p-2" value={to} disabled={busy||refreshing} onChange={e=>{clear();setTo(e.target.value);}}><option value="">Selecione</option>{banks.filter(a=>a.id!==from).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
 <label className="block text-xs">Extrato de origem<input className="block" ref={inputOut} type="file" accept=".csv,.ofx" disabled={busy||refreshing||!valid} onChange={e=>{const f=e.target.files?.[0];if(f)void load(f,'out');}}/></label>
 <label className="block text-xs">Extrato de destino<input className="block" ref={inputIn} type="file" accept=".csv,.ofx" disabled={busy||refreshing||!valid} onChange={e=>{const f=e.target.files?.[0];if(f)void load(f,'in');}}/></label>
 {notice&&<p role="alert" className="text-sm">{notice}</p>}
 {ready&&<><p className="text-xs">{out.name} ↔ {incoming.name} · {pairs.length} grupos compatíveis.</p>{!pairs.length&&<p className="text-sm">Nenhum par exato encontrado. Não classifique automaticamente como receita ou despesa.</p>}<div className="max-h-80 space-y-2 overflow-y-auto">{pairs.map(g=><div key={g.date+':'+g.cents} className="rounded border p-2 text-xs"><strong>{g.date} · {money(g.cents)} · {g.unique?'Candidato único':'Ambíguo — revisão necessária'}</strong><p>Saídas ({g.out.length}):</p>{g.out.map(r=><p key={r.fact.external_id}>{r.fact.description} · {r.fact.external_id}</p>)}<p>Entradas ({g.in.length}):</p>{g.in.map(r=><p key={r.fact.external_id}>{r.fact.description} · {r.fact.external_id}</p>)}{g.unique&&<p>Variação consolidada teórica: R$ 0,00.</p>}</div>)}</div><p className="text-xs">Nenhum lançamento foi criado. A confirmação contábil depende do escritor atômico de transferências.</p></>}
 </>}
 </section>;
}
