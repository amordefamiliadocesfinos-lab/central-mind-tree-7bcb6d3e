import {useEffect,useRef,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {readPersonalCategories,type PersonalCategory} from '@/lib/financial/personalCatalogApi';
import {parseCardPreview,classifyCardRows,cardPurchasePayload,validateCardReceipt,verifyCardEntries,type CardReview} from '@/lib/financial/personalCardImport';
import {signedCents} from '@/lib/financial/personalBankImport';
type Account={id:string;name:string;type:string;balance:number};
const db=supabase as any;
const money=(n:number)=>(n/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
type Preview={account:string;name:string;digest:string;fileType:'ofx'|'pdf';pdfLayout?:string;rows:CardReview[]};
export function PersonalCardImport({contextId,accounts,refreshing,onImported}:{contextId:string;accounts:readonly Account[];refreshing:boolean;onImported:(count:number)=>void}){
 const cards=accounts.filter(a=>a.type==='cartao');
 const [account,setAccount]=useState(''),[preview,setPreview]=useState<Preview|null>(null),[due,setDue]=useState(''),[selected,setSelected]=useState<Record<string,boolean>>({}),[categories,setCategories]=useState<Record<string,string>>({}),[cats,setCats]=useState<PersonalCategory[]>([]),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const epoch=useRef(0),running=useRef(false),input=useRef<HTMLInputElement>(null);
 const clear=()=>{setPreview(null);setDue('');setSelected({});setCategories({});setConfirmed(false);setNotice('');if(input.current)input.current.value='';};
 useEffect(()=>{const c=new AbortController();readPersonalCategories(contextId,c.signal).then(x=>{if(!c.signal.aborted)setCats(x.filter(y=>y.is_active&&y.type!=='receber'));}).catch(()=>{if(!c.signal.aborted)setNotice('Categorias não confirmadas.');});return()=>c.abort();},[contextId]);
 useEffect(()=>{const {data:{subscription}}=supabase.auth.onAuthStateChange(e=>{if(e==='SIGNED_OUT'||e==='SIGNED_IN'||e==='USER_UPDATED'){epoch.current++;running.current=false;setBusy(false);setAccount('');clear();}});return()=>{epoch.current++;subscription.unsubscribe();};},[]);
 const current=cards.find(a=>a.id===account);
 async function load(file:File){
  if(running.current||refreshing||!current)return;const e=++epoch.current;running.current=true;setBusy(true);setPreview(null);setSelected({});setCategories({});setConfirmed(false);setDue('');setNotice('');
  try{
   const ext=file.name.split('.').pop()?.toLowerCase();if((ext!=='ofx'&&ext!=='pdf')||file.size>5*1024*1024)throw Error('Use OFX ou PDF digital de cartão de até 5 MB.');
   const bytes=await file.arrayBuffer(),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
   const pdf=ext==='pdf'?await (await import('@/lib/financial/readPersonalPdf')).readPersonalPdf(bytes,'card'):null;
   const rows=pdf?classifyCardRows(pdf.rows):parseCardPreview(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
   if(e!==epoch.current)return;
   const {data,error}=await db.rpc('fin_mc_import_scope_v1',{p_context:contextId,p_account:account,p_kind:'card'});
   if(error||data?.authorization_confirmed!==true||data.context_id!==contextId||data.account_id!==account||data.kind!=='card')throw Error('Cartão não autorizado neste contexto.');
   if(e===epoch.current)setPreview({account,name:file.name,digest,fileType:ext,pdfLayout:pdf?.layout,rows});
  }catch(err){if(e===epoch.current)setNotice(err instanceof Error?err.message:'Arquivo não confirmado.');}finally{if(e===epoch.current){running.current=false;setBusy(false);}}
 }
 const chosen=preview?.rows.filter(r=>selected[r.fact.external_id])??[];
 let eligible=false;try{cardPurchasePayload(chosen,due,categories);eligible=chosen.every(r=>cats.some(c=>c.id===categories[r.fact.external_id]));}catch{/* incomplete review */}
 async function commit(){
  if(running.current||refreshing||!current||!preview||preview.account!==account||!confirmed||!eligible)return;
  const e=epoch.current;running.current=true;setBusy(true);setNotice('');
  try{
   const payload=cardPurchasePayload(chosen,due,categories);
   const {data,error}=await db.rpc('fin_mc_import_new_facts_v1',{p_context:contextId,p_account:account,p_kind:'card',p_file_name:preview.name,p_file_type:preview.fileType,p_file_digest:preview.digest,p_rows:payload});
   if(error)throw error;const receipt=validateCardReceipt(data,contextId,account,payload.length);
   const entries=[];for(let i=0;i<receipt.rows.length;i+=50){const ids=receipt.rows.slice(i,i+50).map(r=>r.entry_id);const read=await db.from('financial_entries').select('id,context_id,account_id,type,description,value,due_date,import_transaction_date,category_id,import_hash,import_source,lifecycle_status').eq('context_id',contextId).eq('account_id',account).in('id',ids);if(read.error||!Array.isArray(read.data))throw Error('Recibo recebido, compras não confirmadas. Confira antes de repetir.');entries.push(...read.data);}
   verifyCardEntries(entries,receipt,payload,contextId,account);
   const read=await db.from('financial_accounts').select('id,context_id,current_balance:current_balance::text').eq('context_id',contextId).eq('id',account).maybeSingle();
   if(read.error||read.data?.id!==account||read.data?.context_id!==contextId||signedCents(read.data.current_balance)!==receipt.balance)throw Error('Recibo recebido, saldo do cartão não confirmado. Confira antes de repetir.');
   if(e!==epoch.current)return;
   const processed=new Set(payload.map(x=>x.external_id));setPreview(p=>p?{...p,rows:p.rows.filter(r=>!processed.has(r.fact.external_id))}:p);setSelected({});setConfirmed(false);setNotice('Recibo confirmado: '+receipt.newCount+' compras novas; saldo não movimentado.');onImported(receipt.newCount);
  }catch(err){if(e===epoch.current){setConfirmed(false);setNotice((err as {code?:string})?.code==='23505'?'Possível duplicidade: confira os lançamentos existentes.':err instanceof Error?err.message:'Operação não confirmada. Confira antes de repetir com o mesmo documento.');}}finally{if(e===epoch.current){running.current=false;setBusy(false);}}
 }
 const disabled=busy||refreshing;
 return <section className="mt-4 space-y-3 border-t pt-4"><h3 className="font-medium">Importar compras da fatura pessoal</h3><p className="text-xs text-muted-foreground">OFX ou PDF digital de cartão em BRL, com layout reconhecido. Compras geram obrigações a pagar, sem movimentar caixa. Pagamentos, estornos e créditos permanecem separados para conciliação específica.</p>
 {!cards.length?<p className="text-sm">Cadastre primeiro um cartão no contexto pessoal.</p>:<><label className="block text-sm">Cartão<select className="mt-1 w-full rounded border bg-background p-2" value={account} disabled={disabled} onChange={e=>{if(running.current)return;epoch.current++;setAccount(e.target.value);clear();}}><option value="">Selecione</option>{cards.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label><input ref={input} type="file" accept=".ofx,.pdf" aria-label="Selecionar fatura OFX ou PDF" disabled={disabled||!current} onChange={e=>{const f=e.target.files?.[0];if(f)void load(f);}}/></>}
 {notice&&<p role="status" className="text-sm">{notice}</p>}
 {preview&&current&&<><p className="text-xs">{preview.name} · {current.name}</p>{preview.pdfLayout&&<p className="text-xs">{preview.pdfLayout}. Compare todas as linhas, titularidade, moeda e sinais com a fatura original; somente compras confirmadas serão registradas.</p>}<label className="block text-sm">Vencimento da fatura selecionada<input type="date" className="mt-1 block rounded border bg-background p-2" value={due} disabled={disabled} onChange={e=>{setDue(e.target.value);setConfirmed(false);}}/></label>
 <div className="max-h-96 space-y-2 overflow-y-auto">{preview.rows.map(r=><div key={r.fact.external_id} className="rounded border p-2 text-sm"><div>{r.fact.movement_date} · {r.fact.description} · {money(r.cents)}</div>{r.kind!=='purchase'?<p className="text-xs text-muted-foreground">Reservado: {r.kind==='payment'?'pagamento de fatura':r.kind==='credit'?'crédito/estorno':'ajuste a revisar'}. Não será importado como compra.</p>:<><label className="block text-xs"><input type="checkbox" checked={!!selected[r.fact.external_id]} disabled={disabled} onChange={e=>{setSelected(old=>({...old,[r.fact.external_id]:e.target.checked}));setConfirmed(false);}}/> Selecionar compra nova</label>{selected[r.fact.external_id]&&<label className="block text-xs">Categoria obrigatória<select className="w-full rounded border bg-background p-1" value={categories[r.fact.external_id]||''} disabled={disabled} onChange={e=>{setCategories(old=>({...old,[r.fact.external_id]:e.target.value}));setConfirmed(false);}}><option value="">Selecione</option>{cats.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}</>}</div>)}</div>
 <p className="text-sm">{chosen.length} compras · {money(chosen.reduce((n,r)=>n+r.cents,0))} em obrigações, se todas forem novas.</p><label className="block text-xs"><input type="checkbox" checked={confirmed} disabled={disabled||!eligible} onChange={e=>setConfirmed(e.target.checked)}/> Conferi o cartão, o ciclo, o vencimento e que as compras selecionadas não foram lançadas antes.</label><button type="button" className="rounded border px-3 py-2 text-sm disabled:opacity-50" disabled={disabled||!eligible||!confirmed} onClick={()=>void commit()}>Importar compras selecionadas</button></>}
 </section>;
}
