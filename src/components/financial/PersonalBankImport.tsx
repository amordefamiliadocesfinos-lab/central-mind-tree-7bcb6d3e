import {useEffect,useRef,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {readPersonalCategories,type PersonalCategory} from '@/lib/financial/personalCatalogApi';
import {parseBankPreview,previewDelta,signedCents,validateImportReceipt,type BankPreview,type BankReview} from '@/lib/financial/personalBankImport';
type Account={id:string;name:string;type:string;balance:number};
type FilePreview=BankPreview&{name:string;digest:string;accountId:string};
type Choice={selected:boolean;category:string;confirmed:boolean};
const db=supabase as any;
const money=(c:number)=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function PersonalBankImport({contextId,accounts,onImported}:{contextId:string;accounts:readonly Account[];onImported:(receipt:{newCount:number;balance:number})=>void}){
 const banks=accounts.filter(a=>a.type==='banco');
 const [account,setAccount]=useState(''),[preview,setPreview]=useState<FilePreview|null>(null),[choices,setChoices]=useState<Record<string,Choice>>({}),[cats,setCats]=useState<PersonalCategory[]|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[authorized,setAuthorized]=useState(false),[confirm,setConfirm]=useState(false),[receipt,setReceipt]=useState<{newCount:number;balance:number}|null>(null);
 const epoch=useRef(0),running=useRef(false),input=useRef<HTMLInputElement>(null);
 useEffect(()=>{const controller=new AbortController();readPersonalCategories(contextId,controller.signal).then(c=>{if(!controller.signal.aborted)setCats(c);}).catch(()=>{if(!controller.signal.aborted)setNotice('Não foi possível confirmar as categorias deste contexto.');});return()=>controller.abort();},[contextId]);
 useEffect(()=>{const {data:{subscription}}=supabase.auth.onAuthStateChange(e=>{if(e==='SIGNED_IN'||e==='SIGNED_OUT'||e==='USER_UPDATED'){epoch.current++;running.current=false;setAccount('');setPreview(null);setChoices({});setConfirm(false);setAuthorized(false);setBusy(false);setReceipt(null);setNotice('');if(input.current)input.current.value='';}});return()=>{epoch.current++;subscription.unsubscribe();};},[]);
 const reset=(id:string)=>{if(running.current)return;epoch.current++;setAccount(id);setPreview(null);setChoices({});setConfirm(false);setAuthorized(false);setNotice('');setReceipt(null);if(input.current)input.current.value='';};
 const current=banks.find(a=>a.id===account);
 async function load(file:File){
  if(running.current||!current)return;const e=++epoch.current;running.current=true;setBusy(true);setPreview(null);setChoices({});setConfirm(false);setAuthorized(false);setReceipt(null);setNotice('');
  try{
   const ext=file.name.split('.').pop()?.toLowerCase();if(ext!=='csv'&&ext!=='ofx')throw Error('Use CSV revisado ou OFX bancário.');
   if(file.size>5*1024*1024)throw Error('Arquivo acima de 5 MB.');
   const bytes=await file.arrayBuffer();
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
   const parsed=parseBankPreview(new TextDecoder('utf-8',{fatal:true}).decode(bytes),ext);
   const {data,error}=await db.rpc('fin_mc_import_scope_v1',{p_context:contextId,p_account:account,p_kind:'bank'});
   if(error||data?.authorization_confirmed!==true||data?.context_id!==contextId||data?.account_id!==account||data?.kind!=='bank')throw Error('Importação não autorizada para a conta selecionada.');
   if(e!==epoch.current)return;
   setPreview({...parsed,name:file.name,digest,accountId:account});setAuthorized(true);
   setChoices(Object.fromEntries(parsed.rows.map(r=>[r.fact.external_id,{selected:false,category:'',confirmed:false}])));
  }catch(err){if(e===epoch.current)setNotice(err instanceof Error?err.message:'Arquivo não confirmado.');}
  finally{if(e===epoch.current){running.current=false;setBusy(false);}}
 }
 const selected=preview?.rows.filter(r=>choices[r.fact.external_id]?.selected)??[];
 const delta=previewDelta(selected);
 let currentCents:number|null=null;try{if(current)currentCents=signedCents(current.balance);}catch{/* saldo histórico sem precisão em centavos */}
 const projection=currentCents!==null&&Number.isSafeInteger(currentCents+delta)?currentCents+delta:null;
 const eligible=projection!==null&&selected.length>0&&selected.every(r=>r.review!=='card'&&choices[r.fact.external_id]?.confirmed&&(choices[r.fact.external_id]?.category==='none'||cats?.some(c=>c.is_active&&c.id===choices[r.fact.external_id]?.category&&(c.type===r.fact.type||c.type==='ambos'))));
 const update=(r:BankReview,c:Partial<Choice>)=>{setConfirm(false);setChoices(old=>({...old,[r.fact.external_id]:{...old[r.fact.external_id],...c}}));};
 async function commit(){
  if(running.current||!preview||!current||preview.accountId!==account||!authorized||!eligible||!confirm||!uuid.test(contextId)||!uuid.test(account))return;
  const e=epoch.current;running.current=true;setBusy(true);setNotice('');setReceipt(null);
  try{
   const payload=selected.map(r=>({...r.fact,category_id:choices[r.fact.external_id].category==='none'?null:choices[r.fact.external_id].category}));
   const {data,error}=await db.rpc('fin_mc_import_new_facts_v1',{p_context:contextId,p_account:account,p_kind:'bank',p_file_name:preview.name,p_file_type:preview.fileType,p_file_digest:preview.digest,p_rows:payload});
   if(error)throw error;
   const result=validateImportReceipt(data,contextId,account,payload.length);
   const read=await db.from('financial_accounts').select('id,context_id,current_balance:current_balance::text').eq('context_id',contextId).eq('id',account).maybeSingle();
   if(read.error||read.data?.id!==account||read.data?.context_id!==contextId||signedCents(read.data.current_balance)!==result.balance)throw Error('Gravação retornou recibo, mas a posição mudou ou não foi confirmada. Confira antes de repetir.');
   if(e!==epoch.current)return;
   setReceipt(result);setConfirm(false);setPreview(null);setChoices({});setAuthorized(false);if(input.current)input.current.value='';onImported(result);
  }catch(err){if(e===epoch.current){setConfirm(false);const code=(err as {code?:string})?.code;setNotice(code==='23505'?'Possível duplicidade ou fato existente. Nenhum lote parcial será criado; confira e use a conciliação de registros existentes.':code==='42501'?'Operação não autorizada.':err instanceof Error?err.message:'Não foi possível confirmar a operação. Preserve o mesmo arquivo e identificadores antes de repetir.');}}
  finally{if(e===epoch.current){running.current=false;setBusy(false);}}
 }
 return <section className="mt-4 space-y-3 border-t pt-4">
 <h3 className="font-medium">Importar extrato bancário pessoal</h3>
 <p className="text-xs text-muted-foreground">Use OFX bancário ou CSV conferido (id;data;descricao;valor, valor negativo para saída). PDF e faturas exigem revisão própria. Identificadores devem permanecer estáveis. Este fluxo registra somente fatos novos; pagamentos de cartão e movimentos existentes não devem ser lançados novamente.</p>
 <label className="block text-sm">Conta bancária<select className="mt-1 w-full rounded border bg-background p-2" value={account} disabled={busy} onChange={e=>reset(e.target.value)}><option value="">Selecione</option>{banks.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
 <input ref={input} type="file" accept=".csv,.ofx" disabled={busy||!current} onChange={e=>{const f=e.target.files?.[0];if(f)void load(f);}} aria-label="Selecionar extrato bancário"/>
 {notice&&<p role="alert" className="text-sm">{notice}</p>}
 {receipt&&<p role="status" className="text-sm">Recibo confirmado: {receipt.newCount} novos fatos. Saldo registrado: {money(receipt.balance)}.</p>}
 {preview&&current&&<div className="space-y-3">
 <p className="text-xs">{preview.name} · {preview.rows.length} movimentos · {current.name}</p>
 <p className="text-xs">Revise cada linha. PIX e transferências só podem ser selecionados quando comprovadamente não forem transferências entre contas próprias ou quitações já registradas. Pagamentos de cartão ficam pendentes de conciliação específica.</p>
 <div className="max-h-[30rem] overflow-y-auto space-y-2">{preview.rows.map(r=>{const c=choices[r.fact.external_id];return <div key={r.fact.external_id} className="rounded border p-2 space-y-1">
 <div className="flex justify-between gap-2 text-sm"><span>{r.fact.movement_date} · {r.fact.description}</span><strong>{money(r.fact.type==='pagar'?-r.cents:r.cents)}</strong></div>
 {r.review==='card'?<p className="text-xs text-muted-foreground">Pagamento de cartão: reservado para conciliação, sem nova despesa.</p>:<>
 <label className="block text-xs"><input type="checkbox" checked={!!c?.selected} disabled={busy} onChange={e=>update(r,{selected:e.target.checked,confirmed:false})}/> Selecionar fato novo</label>
 {c?.selected&&<><label className="block text-xs">Categoria<select className="w-full rounded border bg-background p-1" value={c.category} disabled={busy||cats===null} onChange={e=>update(r,{category:e.target.value})}><option value="">Selecione</option><option value="none">Sem categoria — revisar depois</option>{cats?.filter(k=>k.is_active&&(k.type===r.fact.type||k.type==='ambos')).map(k=><option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
 <label className="block text-xs"><input type="checkbox" checked={c.confirmed} disabled={busy} onChange={e=>update(r,{confirmed:e.target.checked})}/> {r.review==='transfer'?'Conferi: não é transferência própria, pagamento já contabilizado ou resgate/aplicação.':'Conferi: é fato novo, não é baixa ou movimento já registrado.'}</label></>}
 </>}</div>;})}</div>
 <div className="rounded border p-2 text-sm"><p>{selected.length} selecionados · variação se todos forem novos: {money(delta)}</p><p>Saldo registrado atual: {currentCents===null?'Precisão histórica incompatível':money(currentCents)}</p><p>Projeção: {projection===null?'Indisponível — confira o saldo':money(projection)} (repetições não alteram saldo)</p></div>
 <label className="block text-sm"><input type="checkbox" disabled={busy||!eligible} checked={confirm} onChange={e=>setConfirm(e.target.checked)}/> Conferi o arquivo, a conta e a seleção.</label>
 <button type="button" className="rounded border px-3 py-2 text-sm disabled:opacity-50" disabled={busy||!eligible||!confirm} onClick={()=>void commit()}>{busy?'Processando…':'Importar fatos selecionados'}</button>
 </div>}
 </section>;
}
