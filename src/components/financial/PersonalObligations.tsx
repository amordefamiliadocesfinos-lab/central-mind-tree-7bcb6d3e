import {useEffect,useRef,useState} from 'react';
import {format,startOfMonth,endOfMonth} from 'date-fns';
import {supabase} from '@/integrations/supabase/client';
import {FinancialPeriodPicker} from './FinancialPeriodPicker';
import {PersonalEntryCategory} from './PersonalEntryCategory';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {readPersonalCategories,type PersonalCategory} from '@/lib/financial/personalCatalogApi';
import {manualObligationArgs,submitManualObligation,summarizeObligations,type Direction,type ObligationRow,type ManualInput} from '@/lib/financial/personalObligations';
const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const day=(d:Date)=>format(d,'yyyy-MM-dd');
type Account={id:string;name:string;type:string};
type Result=ReturnType<typeof summarizeObligations>;
export function PersonalObligations({contextId,type,accounts,refreshing,onChanged}:{contextId:string;type:Direction;accounts:readonly Account[];refreshing:boolean;onChanged:()=>void}){
 const [start,setStart]=useState(()=>startOfMonth(new Date())),[end,setEnd]=useState(()=>endOfMonth(new Date()));
 const [result,setResult]=useState<Result|null>(null),[cats,setCats]=useState<PersonalCategory[]|null>(null),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 const [description,setDescription]=useState(''),[value,setValue]=useState(''),[due,setDue]=useState(day(new Date())),[account,setAccount]=useState(''),[category,setCategory]=useState('');
 const [status,setStatus]=useState('all'),[categoryFilter,setCategoryFilter]=useState('all'),[search,setSearch]=useState(''),[showForm,setShowForm]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const pending=useRef<{id:string;payload:string}|null>(null),running=useRef(false),epoch=useRef(0);
 const from=day(start),to=day(end),db=supabase as any;
 useEffect(()=>{
  const controller=new AbortController(),signal=controller.signal;
  setResult(null);setCats(null);setError('');
  async function authorize(){const r=await db.from('financial_contexts').select('id').eq('id',contextId).eq('active',true).eq('model','personal').eq('policy','standard').abortSignal(signal).maybeSingle();if(r.error||r.data?.id!==contextId)throw Error('Contexto indisponível.');}
  async function load(){
   await authorize();
   const [rows,categories]=await Promise.all([
    readFinancialPages<ObligationRow>((a,b)=>db.from('financial_entries').select('id,context_id,type,description,value:value::text,value_paid:value_paid::text,value_supplier_credit:value_supplier_credit::text,value_historical_settlement:value_historical_settlement::text,due_date,account_id,category_id,lifecycle_status',{count:'exact'}).eq('context_id',contextId).eq('type',type).eq('lifecycle_status','active').gte('due_date',from).lte('due_date',to).order('id').range(a,b).abortSignal(signal),signal),
    readPersonalCategories(contextId,signal)
   ]);
   await authorize();
   if(!signal.aborted){setResult(summarizeObligations(rows,contextId,type,day(new Date())));setCats(categories);}
  }
  load().catch(()=>{if(!signal.aborted)setError('Não foi possível confirmar os lançamentos deste contexto.');});
  return()=>controller.abort();
 },[contextId,type,from,to,revision,db]);
 useEffect(()=>{const {data:{subscription}}=supabase.auth.onAuthStateChange(event=>{if(['SIGNED_OUT','SIGNED_IN','USER_UPDATED'].includes(event)){epoch.current++;setResult(null);setCats(null);setError('Sessão alterada. Consulte novamente.');setShowForm(false);setDescription('');setValue('');setAccount('');setCategory('');setNotice('');}});return()=>{epoch.current++;subscription.unsubscribe();};},[]);
 async function submit(e:React.FormEvent){
  e.preventDefault();if(running.current||refreshing||!result||!cats)return;
  const input:ManualInput={type,description,value,due,account:account||null,category:category||null};
  let payload:string;
  try{payload=JSON.stringify(manualObligationArgs(input));if(account&&!accounts.some(a=>a.id===account))throw Error('Conta não disponível.');if(category&&!cats.some(c=>c.id===category&&c.is_active&&(c.type===type||c.type==='ambos')))throw Error('Categoria indisponível.');}catch(e){setNotice(e instanceof Error?e.message:'Confira os campos.');return;}
  if(pending.current&&pending.current.payload!==payload){setNotice('Há uma tentativa não confirmada. Confira a lista e repita os dados anteriores.');return;}
  if(!pending.current)pending.current={id:crypto.randomUUID(),payload};
  const token=epoch.current;running.current=true;setBusy(true);setNotice('');
  try{
   const receipt=await submitManualObligation(db,contextId,pending.current.id,input);
   const read=await db.from('financial_entries').select('id,context_id,type,description,value:value::text,due_date,account_id,category_id').eq('context_id',contextId).eq('id',receipt.id).maybeSingle();
   const x=read.data,args=manualObligationArgs(input);
   if(read.error||x?.id!==receipt.id||x.context_id!==contextId||x.type!==type||x.description!==args.p_description||Number(x.value)!==Number(args.p_value)||x.due_date!==due||x.account_id!==args.p_account||x.category_id!==args.p_category)throw Error('Registro não confirmado.');
   pending.current=null;
   if(token===epoch.current){setNotice('Lançamento confirmado. Nenhum movimento de caixa foi criado.');setDescription('');setValue('');setAccount('');setCategory('');setShowForm(false);if(due<from||due>to){const date=new Date(due+'T12:00:00');setStart(startOfMonth(date));setEnd(endOfMonth(date));}setRevision(v=>v+1);onChanged();}
  }catch(e){const code=(e as {code?:string})?.code;if(code&&['22023','23505','42501'].includes(code))pending.current=null;if(token===epoch.current)setNotice(code==='42501'?'Operação não autorizada.':code==='22023'?'Confira os dados.':code==='23505'?'Conflito de registro. Confira a lista.':'Resultado não confirmado. Consulte os registros antes de repetir a mesma solicitação.');}
  finally{running.current=false;if(token===epoch.current)setBusy(false);}
 }
 const filtered=result?.rows.filter(r=>(status==='all'||(status==='open'?r.remaining>0:r.remaining===0))&&(categoryFilter==='all'||(categoryFilter==='none'?r.category_id===null:r.category_id===categoryFilter))&&r.description.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR')))??[];
 return <section className="mt-4 space-y-3" aria-label={type==='pagar'?'Lançamentos a pagar':'Lançamentos a receber'}>
  <div className="flex flex-wrap items-center justify-between gap-2"><FinancialPeriodPicker startDate={start} endDate={end} onChange={(a,b)=>{setResult(null);setStart(a);setEnd(b);}}/><Button type="button" disabled={!result||!cats||refreshing||busy} onClick={()=>setShowForm(v=>!v)}>{type==='pagar'?'Nova conta a pagar':'Nova conta a receber'}</Button></div>
  <p className="text-xs text-muted-foreground">Período por vencimento. Cadastro manual registra um compromisso, não uma movimentação bancária. Para baixas por extrato, utilize Extratos e conciliação.</p>
  {notice&&<p role="status" className="text-sm">{notice}</p>}
  {showForm&&<form onSubmit={submit} className="rounded-xl border p-4"><fieldset disabled={busy||refreshing||!result||!cats} className="grid gap-3 sm:grid-cols-2">
   <label className="sm:col-span-2 text-sm">Descrição<Input required maxLength={500} value={description} onChange={e=>setDescription(e.target.value)}/></label>
   <label className="text-sm">Valor (R$)<Input required inputMode="decimal" value={value} onChange={e=>setValue(e.target.value)}/></label>
   <label className="text-sm">Vencimento<Input required type="date" value={due} onChange={e=>setDue(e.target.value)}/></label>
   <label className="text-sm">Conta (opcional)<select className="mt-1 block w-full rounded-md border bg-background p-2" value={account} onChange={e=>setAccount(e.target.value)}><option value="">Sem conta vinculada</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
   <label className="text-sm">Categoria (opcional)<select className="mt-1 block w-full rounded-md border bg-background p-2" value={category} onChange={e=>setCategory(e.target.value)}><option value="">Sem categoria</option>{cats?.filter(c=>c.is_active&&(c.type===type||c.type==='ambos')).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
   <div className="flex gap-2 sm:col-span-2"><Button type="submit">{busy?'Registrando…':'Registrar lançamento'}</Button><Button variant="outline" type="button" onClick={()=>setShowForm(false)}>Fechar</Button></div>
  </fieldset></form>}
  {error?<p role="alert" className="text-sm text-destructive">{error} <button type="button" className="underline" onClick={()=>{setBusy(false);setRevision(v=>v+1);}}>Consultar novamente</button></p>:!result?<p role="status" className="text-sm text-muted-foreground">Consultando lançamentos…</p>:<>
   <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">Principal restante no período</p><p className="text-lg font-semibold tabular-nums">{money.format(result.remaining)}</p></div>
   <div className="flex flex-wrap gap-2"><Input aria-label="Pesquisar lançamentos" placeholder="Pesquisar descrição" value={search} onChange={e=>setSearch(e.target.value)} className="max-w-xs"/><select aria-label="Situação" value={status} onChange={e=>setStatus(e.target.value)} className="rounded-md border bg-background p-2 text-sm"><option value="all">Todos</option><option value="open">Em aberto</option><option value="settled">Liquidados</option></select><select aria-label="Filtrar categoria" value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)} className="rounded-md border bg-background p-2 text-sm"><option value="all">Todas as categorias</option><option value="none">Sem categoria</option>{cats?.filter(c=>c.type===type||c.type==='ambos').map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
   {filtered.length===0?<p className="text-sm text-muted-foreground">Nenhum lançamento neste recorte.</p>:<div className="overflow-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b"><th className="p-2">Vencimento</th><th className="p-2">Descrição</th><th className="p-2">Situação</th><th className="p-2 text-right">Valor</th><th className="p-2 text-right">Restante</th></tr></thead><tbody>{[...filtered].sort((a,b)=>a.due_date.localeCompare(b.due_date)||a.id.localeCompare(b.id)).map(r=><tr key={r.id} className="border-b"><td className="p-2 whitespace-nowrap">{r.due_date.split('-').reverse().join('/')}</td><td className="p-2">{r.description}<div className="text-xs text-muted-foreground">{cats?.find(c=>c.id===r.category_id)?.name??'Sem categoria'} · {accounts.find(a=>a.id===r.account_id)?.name??'Conta não vinculada/ativa'}</div>{cats&&<PersonalEntryCategory key={'category:'+r.id} contextId={contextId} entryId={r.id} current={r.category_id} type={type} categories={cats} disabled={refreshing||busy} onChanged={()=>{setNotice('Categoria atualizada. Nenhum movimento de caixa foi criado.');setRevision(v=>v+1);onChanged();}}/>}</td><td className="p-2">{r.status}</td><td className="p-2 text-right tabular-nums">{money.format(Number(r.value))}</td><td className="p-2 text-right tabular-nums">{money.format(r.remaining)}</td></tr>)}</tbody></table></div>}
  </>}
 </section>;
}
