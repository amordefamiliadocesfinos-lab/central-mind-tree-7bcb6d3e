import {useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Badge} from '@/components/ui/badge';
import {PersonalInvoiceSettlement} from './PersonalInvoiceSettlement';
import {supabase} from '@/integrations/supabase/client';
import {readPersonalCategories,type PersonalCategory} from '@/lib/financial/personalCatalogApi';
import {parseBankPreview,previewDelta,signedCents,validateImportReceipt,type BankPreview,type BankReview} from '@/lib/financial/personalBankImport';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {reconciliationTargets,validateReconcileReceipt,verifyReconciledMovement,type ReconcileEntry,type ReconcileMovement,type ReconcileTarget} from '@/lib/financial/personalBankReconcile';
type Account={id:string;name:string;type:string;balance:number};
type FilePreview=BankPreview&{name:string;digest:string;accountId:string};
type Choice={selected:boolean;category:string;confirmed:boolean};
const db=supabase as any;
const money=(c:number)=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function PersonalBankImport({contextId,accounts,refreshing=false,onImported,onReconciled}:{contextId:string;accounts:readonly Account[];refreshing?:boolean;onImported:(receipt:{newCount:number;balance:number})=>void;onReconciled:(receipt:{balance:number;replayed:boolean;mode:'entry'|'movement'})=>void}){
 const banks=accounts.filter(a=>a.type==='banco');
 const [account,setAccount]=useState(''),[preview,setPreview]=useState<FilePreview|null>(null),[choices,setChoices]=useState<Record<string,Choice>>({}),[cats,setCats]=useState<PersonalCategory[]|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[authorized,setAuthorized]=useState(false),[confirm,setConfirm]=useState(false),[receipt,setReceipt]=useState<{newCount:number;balance:number}|null>(null);
 const [invoiceId,setInvoiceId]=useState('');
 const [registered,setRegistered]=useState<Set<string>>(new Set()),[status,setStatus]=useState('pending'),[search,setSearch]=useState(''),[direction,setDirection]=useState('all'),[start,setStart]=useState(''),[end,setEnd]=useState(''),[batchCategory,setBatchCategory]=useState('');
 const [reviewId,setReviewId]=useState(''),[targets,setTargets]=useState<ReconcileTarget[]>([]),[targetKey,setTargetKey]=useState(''),[reconcileConfirm,setReconcileConfirm]=useState(false);
 const clearReconcile=()=>{setInvoiceId('');setReviewId('');setTargets([]);setTargetKey('');setReconcileConfirm(false);};
 const epoch=useRef(0),running=useRef(false),input=useRef<HTMLInputElement>(null);
 useEffect(()=>{const controller=new AbortController();readPersonalCategories(contextId,controller.signal).then(c=>{if(!controller.signal.aborted)setCats(c);}).catch(()=>{if(!controller.signal.aborted)setNotice('Não foi possível confirmar as categorias deste contexto.');});return()=>controller.abort();},[contextId]);
 useEffect(()=>{const {data:{subscription}}=supabase.auth.onAuthStateChange(e=>{if(e==='SIGNED_IN'||e==='SIGNED_OUT'||e==='USER_UPDATED'){epoch.current++;running.current=false;setAccount('');setPreview(null);setChoices({});setConfirm(false);setAuthorized(false);setBusy(false);setReceipt(null);setNotice('');clearReconcile();if(input.current)input.current.value='';}});return()=>{epoch.current++;subscription.unsubscribe();};},[]);
 const reset=(id:string)=>{if(running.current)return;epoch.current++;setAccount(id);setPreview(null);setChoices({});setConfirm(false);setAuthorized(false);setNotice('');setReceipt(null);clearReconcile();if(input.current)input.current.value='';};
 const current=banks.find(a=>a.id===account);
 async function load(file:File){
  if(running.current||refreshing||!current)return;const e=++epoch.current;running.current=true;setBusy(true);setPreview(null);setChoices({});setConfirm(false);setAuthorized(false);setReceipt(null);setNotice('');clearReconcile();
  try{
   const ext=file.name.split('.').pop()?.toLowerCase();if(ext!=='csv'&&ext!=='ofx'&&ext!=='pdf')throw Error('Use CSV revisado, OFX bancário ou PDF digital.');
   if(file.size>5*1024*1024)throw Error('Arquivo acima de 5 MB.');
   const bytes=await file.arrayBuffer();
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
   const parsed:BankPreview=ext==='pdf'?await (async()=>{const pdf=await (await import('@/lib/financial/readPersonalPdf')).readPersonalPdf(bytes,'bank');return {fileType:'pdf',rows:pdf.rows,pdfEvidence:pdf};})():parseBankPreview(new TextDecoder('utf-8',{fatal:true}).decode(bytes),ext);
   const {data,error}=await db.rpc('fin_mc_import_scope_v1',{p_context:contextId,p_account:account,p_kind:'bank'});
   if(error||data?.authorization_confirmed!==true||data?.context_id!==contextId||data?.account_id!==account||data?.kind!=='bank')throw Error('Importação não autorizada para a conta selecionada.');
   const movements=await readFinancialPages<ReconcileMovement>((from,to)=>db.from('financial_movements').select('id,context_id,account_id,entry_id,movement_date,value,import_hash,import_external_id',{count:'exact'}).eq('context_id',contextId).eq('account_id',account).order('id').range(from,to));
   if(movements.some(m=>m.context_id!==contextId||m.account_id!==account))throw Error('Movimentos fora do contexto autorizado.');
   if(e!==epoch.current)return;
   setRegistered(new Set(parsed.rows.filter(r=>movements.some(m=>m.import_external_id===r.fact.external_id&&m.movement_date===r.fact.movement_date&&Number(m.value)===Number(r.fact.value))).map(r=>r.fact.external_id)));setStatus('pending');setSearch('');setDirection('all');setStart('');setEnd('');setBatchCategory('');
   setPreview({...parsed,name:file.name,digest,accountId:account});setAuthorized(true);
   setChoices(Object.fromEntries(parsed.rows.map(r=>[r.fact.external_id,{selected:false,category:'',confirmed:false}])));
  }catch(err){if(e===epoch.current)setNotice(err instanceof Error?err.message:'Arquivo não confirmado.');}
  finally{if(e===epoch.current){running.current=false;setBusy(false);}}
 }
 const rows=preview?.rows??[];
 const norm=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const visible=rows.filter(r=>(status==='all'||(status==='done')===registered.has(r.fact.external_id))&&(direction==='all'||r.fact.type===direction)&&(!start||r.fact.movement_date>=start)&&(!end||r.fact.movement_date<=end)&&norm(r.fact.description+' '+r.fact.movement_date+' '+money(r.cents)).includes(norm(search)));
 const batch=visible.filter(r=>!registered.has(r.fact.external_id)&&r.review!=='card');
 const selected=rows.filter(r=>!registered.has(r.fact.external_id)&&choices[r.fact.external_id]?.selected);
 const delta=previewDelta(selected);
 let currentCents:number|null=null;try{if(current)currentCents=signedCents(current.balance);}catch{/* saldo histórico sem precisão em centavos */}
 const projection=currentCents!==null&&Number.isSafeInteger(currentCents+delta)?currentCents+delta:null;
 const eligible=projection!==null&&selected.length>0&&selected.every(r=>r.review!=='card'&&choices[r.fact.external_id]?.confirmed&&(choices[r.fact.external_id]?.category==='none'||cats?.some(c=>c.is_active&&c.id===choices[r.fact.external_id]?.category&&(c.type===r.fact.type||c.type==='ambos'))));
 const update=(r:BankReview,c:Partial<Choice>)=>{if(c.selected&&reviewId===r.fact.external_id)clearReconcile();setConfirm(false);setChoices(old=>({...old,[r.fact.external_id]:{...old[r.fact.external_id],...c}}));};
 async function commit(){
  if(running.current||refreshing||!preview||!current||preview.accountId!==account||!authorized||!eligible||!confirm||!uuid.test(contextId)||!uuid.test(account))return;
  const e=epoch.current;running.current=true;setBusy(true);setNotice('');setReceipt(null);
  try{
   const payload=selected.map(r=>({...r.fact,category_id:choices[r.fact.external_id].category==='none'?null:choices[r.fact.external_id].category}));
   const {data,error}=await db.rpc('fin_mc_import_new_facts_v1',{p_context:contextId,p_account:account,p_kind:'bank',p_file_name:preview.name,p_file_type:preview.fileType,p_file_digest:preview.digest,p_rows:payload});
   if(error)throw error;
   const result=validateImportReceipt(data,contextId,account,payload.length);
   const read=await db.from('financial_accounts').select('id,context_id,current_balance:current_balance::text').eq('context_id',contextId).eq('id',account).maybeSingle();
   if(read.error||read.data?.id!==account||read.data?.context_id!==contextId||signedCents(read.data.current_balance)!==result.balance)throw Error('Gravação retornou recibo, mas a posição mudou ou não foi confirmada. Confira antes de repetir.');
   if(e!==epoch.current)return;
   setReceipt(result);setConfirm(false);const processed=new Set(selected.map(r=>r.fact.external_id));setPreview(p=>p?{...p,rows:p.rows.filter(r=>!processed.has(r.fact.external_id))}:p);setChoices({});clearReconcile();onImported(result);
  }catch(err){if(e===epoch.current){setConfirm(false);const code=(err as {code?:string})?.code;setNotice(code==='23505'?'Possível duplicidade ou fato existente. Nenhum lote parcial será criado; confira e use a conciliação de registros existentes.':code==='42501'?'Operação não autorizada.':err instanceof Error?err.message:'Não foi possível confirmar a operação. Preserve o mesmo arquivo e identificadores antes de repetir.');}}
  finally{if(e===epoch.current){running.current=false;setBusy(false);}}
 }
 const reviewRow=preview?.rows.find(r=>r.fact.external_id===reviewId);
 const target=targets.find(t=>t.mode+':'+t.id===targetKey);
 async function findTargets(row:BankReview){
  if(running.current||refreshing||!authorized||!preview||preview.accountId!==account||row.review==='card')return;
  const e=epoch.current;running.current=true;setBusy(true);setNotice('');setReceipt(null);setConfirm(false);
  setReviewId(row.fact.external_id);setTargets([]);setTargetKey('');setReconcileConfirm(false);
  setChoices(old=>({...old,[row.fact.external_id]:{selected:false,category:'',confirmed:false}}));
  try{
   const scope=await db.rpc('fin_mc_import_scope_v1',{p_context:contextId,p_account:account,p_kind:'bank'});
   if(scope.error||scope.data?.authorization_confirmed!==true||scope.data?.context_id!==contextId||scope.data?.account_id!==account||scope.data?.kind!=='bank')throw Error('Conciliação não autorizada para esta conta.');
   if(e!==epoch.current)return;
   const [entries,movements]=await Promise.all([
    readFinancialPages<ReconcileEntry>((from,to)=>db.from('financial_entries').select('id,context_id,account_id,type,description,due_date,value,value_paid,lifecycle_status,is_conciliated,import_source,value_supplier_credit,value_historical_settlement,order_id,purchase_order_id,external_freight_purchase_order_id',{count:'exact'}).eq('context_id',contextId).eq('type',row.fact.type).eq('lifecycle_status','active').order('id').range(from,to)),
    readFinancialPages<ReconcileMovement>((from,to)=>db.from('financial_movements').select('id,context_id,account_id,entry_id,movement_date,value,import_hash,import_external_id',{count:'exact'}).eq('context_id',contextId).eq('account_id',account).eq('movement_date',row.fact.movement_date).order('id').range(from,to))
   ]);
   if(entries.some(x=>x.context_id!==contextId)||movements.some(x=>x.context_id!==contextId||x.account_id!==account))throw Error('Consulta retornou registros fora da conta autorizada.');
   if(e!==epoch.current)return;
   const candidates=reconciliationTargets(contextId,account,row,entries,movements);setTargets(candidates);
   if(!candidates.length)setNotice('Nenhum candidato compatível encontrado. Se o fato já estiver contabilizado, não o importe como novo.');
  }catch(err){if(e===epoch.current)setNotice(err instanceof Error?err.message:'Não foi possível consultar registros existentes.');}
  finally{if(e===epoch.current){running.current=false;setBusy(false);}}
 }
 async function commitReconcile(){
  if(running.current||refreshing||!authorized||!preview||preview.accountId!==account||!current||!reviewRow||reviewRow.review==='card'||!target||!reconcileConfirm||!uuid.test(contextId)||!uuid.test(account)||!uuid.test(target.id))return;
  const e=epoch.current,row=reviewRow,chosen=target;running.current=true;setBusy(true);setNotice('');setReceipt(null);setConfirm(false);
  try{
   const {data,error}=await db.rpc('fin_mc_reconcile_bank_fact_v1',{p_context:contextId,p_account:account,p_mode:chosen.mode,p_target:chosen.id,p_file_name:preview.name,p_file_type:preview.fileType,p_file_digest:preview.digest,p_external:row.fact.external_id,p_type:row.fact.type,p_description:row.fact.description,p_value:row.fact.value,p_date:row.fact.movement_date});
   if(error)throw error;
   const result=validateReconcileReceipt(data,chosen,row);
   const [movement,read]=await Promise.all([
    db.from('financial_movements').select('id,context_id,account_id,entry_id,movement_date,value,import_hash,import_external_id').eq('context_id',contextId).eq('account_id',account).eq('id',result.movementId).maybeSingle(),
    db.from('financial_accounts').select('id,context_id,current_balance:current_balance::text').eq('context_id',contextId).eq('id',account).maybeSingle()
   ]);
   if(movement.error)throw Error('Recibo recebido, mas a evidência não foi confirmada. Confira antes de repetir.');
   verifyReconciledMovement(movement.data,contextId,account,row,result);
   if(read.error||read.data?.id!==account||read.data?.context_id!==contextId||signedCents(read.data.current_balance)!==result.balance)throw Error('Recibo recebido, mas o saldo não foi confirmado. Confira antes de repetir.');
   if(e!==epoch.current)return;
   setPreview(p=>p?{...p,rows:p.rows.filter(r=>r.fact.external_id!==row.fact.external_id)}:p);clearReconcile();setConfirm(false);
   onReconciled({balance:result.balance,replayed:result.replayed,mode:chosen.mode});
  }catch(err){if(e===epoch.current){setReconcileConfirm(false);const code=(err as {code?:string})?.code;setNotice(code==='23505'?'Registro já evidenciado ou possível duplicidade. Confira o histórico antes de continuar.':code==='42501'?'Conciliação não autorizada.':err instanceof Error?err.message:'Não foi possível confirmar a conciliação. Preserve o arquivo, a linha e o vínculo antes de repetir.');}}
  finally{if(e===epoch.current){running.current=false;setBusy(false);}}
 }
 return <section className="mt-4 space-y-3 border-t pt-4">
 <h3 className="font-medium">Importar extrato bancário pessoal</h3>
 <p className="text-xs text-muted-foreground">Use OFX bancário ou CSV conferido (id;data;descricao;valor, valor negativo para saída). PDF digital Itaú: saldos diários conferidos; layouts não reconhecidos são recusados. Identificadores devem permanecer estáveis. Registre fatos novos ou concilie registros existentes. Pagamentos de cartão exigem tratamento específico.</p>
 <label className="block text-sm">Conta bancária<select className="mt-1 w-full rounded border bg-background p-2" value={account} disabled={busy||refreshing} onChange={e=>reset(e.target.value)}><option value="">Selecione</option>{banks.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
 <input ref={input} type="file" accept=".csv,.ofx,.pdf" disabled={busy||refreshing||!current} onChange={e=>{const f=e.target.files?.[0];if(f)void load(f);}} aria-label="Selecionar extrato bancário"/>
 {notice&&<p role="alert" className="text-sm">{notice}</p>}
 {receipt&&<p role="status" className="text-sm">Recibo confirmado: {receipt.newCount} novos fatos. Saldo registrado: {money(receipt.balance)}.</p>}
 {preview&&current&&<div className="space-y-3">
 <p className="text-xs">{preview.name} · {preview.rows.length} movimentos · {current.name}</p>
 {preview.pdfEvidence&&<div className="rounded border p-2 text-xs"><p>{preview.pdfEvidence.layout} · {preview.pdfEvidence.sourcePages} páginas de lançamentos</p><p>Saldo inicial do documento: {money(preview.pdfEvidence.opening!)} · saldo final de lançamentos: {money(preview.pdfEvidence.closing!)}. Limites e rendimentos não lançados ficam fora da escrituração.</p><p>Confira a titularidade, período e todos os lançamentos no PDF original. O saldo do documento não substitui o saldo cadastrado.</p></div>}
 <p className="text-xs">Revise cada linha. PIX e transferências só podem ser classificados como fatos novos quando não forem transferências próprias ou quitações já registradas. Para registros existentes, utilize a conciliação. Pagamentos de cartão usam a quitação composta quando disponível.</p>
 <div className="rounded-xl border bg-background p-3 space-y-3"><div className="flex flex-wrap gap-2"><Badge variant="secondary">Total: {rows.length}</Badge><Badge variant="outline">Já importadas: {rows.filter(r=>registered.has(r.fact.external_id)).length}</Badge><Badge variant="outline">Pendentes: {rows.filter(r=>!registered.has(r.fact.external_id)).length}</Badge></div><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"><Input aria-label="Pesquisar movimentos" placeholder="Buscar descrição ou valor" value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Situação" className="rounded border p-2 bg-background" value={status} onChange={e=>setStatus(e.target.value)}><option value="pending">Pendentes</option><option value="done">Já importadas</option><option value="all">Todas</option></select><select aria-label="Tipo" className="rounded border p-2 bg-background" value={direction} onChange={e=>{setDirection(e.target.value);setBatchCategory('');}}><option value="all">Entradas e saídas</option><option value="receber">Entradas</option><option value="pagar">Saídas</option></select><div className="flex gap-1"><Input type="date" aria-label="Data inicial" value={start} onChange={e=>setStart(e.target.value)}/><Input type="date" aria-label="Data final" value={end} onChange={e=>setEnd(e.target.value)}/></div></div><div className="flex flex-wrap gap-2 items-center"><Button variant="outline" size="sm" disabled={busy||refreshing||!batch.length} onClick={()=>{clearReconcile();setConfirm(false);setChoices(old=>({...old,...Object.fromEntries(batch.map(r=>[r.fact.external_id,{selected:true,category:old[r.fact.external_id]?.category||'',confirmed:false}]))}));}}>Selecionar pendentes visíveis ({batch.length})</Button><Button variant="ghost" size="sm" disabled={busy||refreshing} onClick={()=>{setChoices({});setConfirm(false);}}>Limpar seleção</Button><select aria-label="Categoria em lote" className="rounded border p-2 bg-background" value={batchCategory} onChange={e=>setBatchCategory(e.target.value)}><option value="">Categoria em lote</option>{cats?.filter(c=>c.is_active&&selected.length>0&&selected.every(r=>c.type===r.fact.type||c.type==='ambos')).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><Button variant="outline" size="sm" disabled={busy||refreshing||!batchCategory||!selected.length||!cats?.some(c=>c.id===batchCategory&&c.is_active&&selected.every(r=>c.type===r.fact.type||c.type==='ambos'))} onClick={()=>{setConfirm(false);setChoices(old=>({...old,...Object.fromEntries(selected.map(r=>[r.fact.external_id,{selected:true,category:batchCategory,confirmed:false}]))}));}}>Aplicar categoria</Button></div><p className="text-xs text-muted-foreground">{visible.length} linhas visíveis · {selected.length} selecionadas no total</p></div>
 <div className="max-h-[30rem] overflow-y-auto space-y-2">{visible.map(r=>{const c=choices[r.fact.external_id];return <div key={r.fact.external_id} className="rounded border p-2 space-y-1">
 <div className="flex justify-between gap-2 text-sm"><span>{r.fact.movement_date} · {r.fact.description}</span><strong>{money(r.fact.type==='pagar'?-r.cents:r.cents)}</strong></div>
 {registered.has(r.fact.external_id)?<Badge variant="secondary">Já importada</Badge>:r.review==='card'?<><p className="text-xs text-muted-foreground">Pagamento de cartão: não importar como nova despesa.</p>{r.fact.type==='pagar'&&<button type="button" className="text-xs underline" disabled={busy||refreshing} onClick={()=>{clearReconcile();setInvoiceId(r.fact.external_id);setConfirm(false);}}>Quitar fatura existente</button>}{invoiceId===r.fact.external_id&&<PersonalInvoiceSettlement key={account+':'+r.fact.external_id} contextId={contextId} bank={account} accounts={accounts} row={r} source={preview} refreshing={busy||refreshing} onDone={result=>{setPreview(p=>p?{...p,rows:p.rows.filter(x=>x.fact.external_id!==r.fact.external_id)}:p);clearReconcile();setConfirm(false);onReconciled({balance:result.balance,replayed:result.replayed,mode:'entry'});setNotice('Grupo de quitação confirmado: '+result.groupId);}}/>}</>:<>
 <button type="button" className="text-xs underline underline-offset-2" disabled={busy||refreshing} onClick={()=>void findTargets(r)}>Conciliar registro existente</button>
 <label className="block text-xs"><input type="checkbox" checked={!!c?.selected} disabled={busy||refreshing} onChange={e=>update(r,{selected:e.target.checked,confirmed:false})}/> Selecionar fato novo</label>
 {c?.selected&&<><label className="block text-xs">Categoria<select className="w-full rounded border bg-background p-1" value={c.category} disabled={busy||refreshing||cats===null} onChange={e=>update(r,{category:e.target.value})}><option value="">Selecione</option><option value="none">Sem categoria — revisar depois</option>{cats?.filter(k=>k.is_active&&(k.type===r.fact.type||k.type==='ambos')).map(k=><option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
 <label className="block text-xs"><input type="checkbox" checked={c.confirmed} disabled={busy||refreshing} onChange={e=>update(r,{confirmed:e.target.checked})}/> {r.review==='transfer'?'Conferi: não é transferência própria, pagamento já contabilizado ou resgate/aplicação.':'Conferi: é fato novo, não é baixa ou movimento já registrado.'}</label></>}
 </>}{!registered.has(r.fact.external_id)&&reviewId===r.fact.external_id&&r.review!=='card'&&<div className="space-y-2 rounded border bg-muted/30 p-2 text-xs"><p className="font-medium">Conciliação individual — {r.fact.description}</p><p>Escolha apenas o registro que corresponde ao documento. A validação definitiva ocorre no banco.</p><label className="block">Registro existente<select aria-label="Registro existente" className="mt-1 w-full rounded border bg-background p-1" value={targetKey} disabled={busy||refreshing} onChange={e=>{setTargetKey(e.target.value);setReconcileConfirm(false);}}><option value="">Selecione um candidato</option>{targets.map(t=><option key={t.mode+':'+t.id} value={t.mode+':'+t.id}>{t.mode==='movement'?'Vincular movimento — sem alterar saldo':'Baixar obrigação — saldo será atualizado'} · {t.description} · {t.date} · {money(t.amount)}</option>)}</select></label>{target&&<><p>{target.mode==='movement'?'O saldo não muda; somente a evidência é vinculada.':'Será registrada uma baixa de '+money(r.cents)+' na obrigação existente, sem criar outra receita ou despesa.'}</p><label className="block"><input type="checkbox" disabled={busy||refreshing} checked={reconcileConfirm} onChange={e=>setReconcileConfirm(e.target.checked)}/> Conferi a correspondência do extrato e do registro; não é transferência própria pendente nem pagamento de cartão.</label><button type="button" className="rounded border px-2 py-1" disabled={busy||refreshing||!reconcileConfirm} onClick={()=>void commitReconcile()}>Confirmar conciliação</button></>}<button type="button" className="underline" disabled={busy||refreshing} onClick={clearReconcile}>Cancelar seleção</button></div>}</div>;})}</div>
 <div className="rounded border p-2 text-sm"><p>{selected.length} selecionados · variação se todos forem novos: {money(delta)}</p><p>Saldo registrado atual: {currentCents===null?'Precisão histórica incompatível':money(currentCents)}</p><p>Projeção: {projection===null?'Indisponível — confira o saldo':money(projection)} (repetições não alteram saldo)</p></div>
 <label className="block text-sm"><input type="checkbox" disabled={busy||refreshing||!eligible} checked={confirm} onChange={e=>setConfirm(e.target.checked)}/> Conferi o arquivo, a conta e a seleção.</label>
 <button type="button" className="rounded border px-3 py-2 text-sm disabled:opacity-50" disabled={busy||refreshing||!eligible||!confirm} onClick={()=>void commit()}>{busy?'Processando…':'Importar fatos selecionados'}</button>
 </div>}
 </section>;
}
