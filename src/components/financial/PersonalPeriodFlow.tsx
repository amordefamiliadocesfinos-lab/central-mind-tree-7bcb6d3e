import {useEffect,useState} from 'react';
import {format,startOfMonth,endOfMonth} from 'date-fns';
import {supabase} from '@/integrations/supabase/client';
import {FinancialPeriodPicker} from './FinancialPeriodPicker';
import {PersonalRealizedChart} from './PersonalCashCharts';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {summarizePersonalCash,validatePersonalEconomicTotals,type CashMovement} from '@/lib/financial/personalPeriodFlow';
const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const localDate=(d:Date)=>format(d,'yyyy-MM-dd');
type Cash=ReturnType<typeof summarizePersonalCash>;
type Economic=ReturnType<typeof validatePersonalEconomicTotals>;
type Result={contextId:string;from:string;to:string;cash:Cash;economic:Economic};
export function PersonalPeriodFlow({contextId,revision=0,showChart=false}:{contextId:string;revision?:number;showChart?:boolean}){
 const [start,setStart]=useState(()=>startOfMonth(new Date()));
 const [end,setEnd]=useState(()=>endOfMonth(new Date()));
 const [result,setResult]=useState<Result|null>(null),[error,setError]=useState(''),[reload,setReload]=useState(0);
 const [direction,setDirection]=useState<'all'|'in'|'out'>('all');
 const from=localDate(start),to=localDate(end);
 useEffect(()=>{
  const controller=new AbortController(),signal=controller.signal;
  setResult(null);setError('');
  const db=supabase as any;
  const authorize=async()=>{const {data,error}=await db.from('financial_contexts').select('id').eq('id',contextId).eq('active',true).eq('model','personal').eq('policy','standard').abortSignal(signal).maybeSingle();if(error||data?.id!==contextId)throw Error('Contexto não autorizado.');};
  async function load(){
   if((Date.parse(to)-Date.parse(from))/86400000>366)throw Error('Selecione um período de até 367 dias.');
   await authorize();
   const [rows,economic]=await Promise.all([
    readFinancialPages<CashMovement>((first,last)=>db.from('financial_movements').select('id,context_id,movement_date,value:value::text,entry:financial_entries!fin_mc_movement_entry_fk(context_id,type,description),account:financial_accounts!fin_mc_movement_account_fk(context_id,type,name)',{count:'exact'}).eq('context_id',contextId).gte('movement_date',from).lte('movement_date',to).order('id').range(first,last).abortSignal(signal),signal),
    db.rpc('fin_mc_personal_economic_totals_v1',{p_context:contextId,p_from:from,p_to:to}).abortSignal(signal),
   ]);
   if(economic.error)throw Error('Totais por competência indisponíveis.');
   const cash=summarizePersonalCash(rows,contextId,from,to);
   const totals=validatePersonalEconomicTotals(economic.data,contextId,from,to);
   await authorize();
   if(!signal.aborted)setResult({contextId,from,to,cash,economic:totals});
  }
  load().catch(e=>{if(!signal.aborted)setError(e instanceof Error?e.message:'Não foi possível consultar os movimentos.');});
  const {data:{subscription}}=supabase.auth.onAuthStateChange(event=>{if(['SIGNED_OUT','SIGNED_IN','USER_UPDATED'].includes(event)){controller.abort();setResult(null);setError('Sessão alterada. Consulte novamente.');}});
  return()=>{controller.abort();subscription.unsubscribe();};
 },[contextId,from,to,revision,reload]);
 const visible=result?.contextId===contextId&&result.from===from&&result.to===to?result:null;
 const rows=visible?.cash.movements.filter(r=>direction==='all'||(direction==='in'?r.signed>0:r.signed<0))??[];
 return <section aria-label="Entradas e saídas pessoais" className="space-y-3 rounded-2xl border border-[#e0e9f6] bg-white p-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-[#233953]">Entradas e saídas por período</h3><FinancialPeriodPicker startDate={start} endDate={end} onChange={(a,b)=>{setResult(null);setStart(a);setEnd(b);}}/></div>
  {error?<div role="alert" className="text-sm text-destructive">{error} <button className="underline" type="button" onClick={()=>setReload(v=>v+1)}>Consultar novamente</button></div>:!visible?<p role="status" className="text-sm text-muted-foreground">Consultando movimentos do período…</p>:<>
   <dl className="grid gap-2 sm:grid-cols-3">
    {([{label:'Entradas realizadas',value:visible.cash.incoming,color:'text-emerald-700'},{label:'Saídas realizadas',value:visible.cash.outgoing,color:'text-red-700'},{label:'Variação de caixa',value:visible.cash.net,color:'text-[#233953]'}]).map(x=><div key={x.label} className="rounded-xl border p-3"><dt className="text-xs text-muted-foreground">{x.label}</dt><dd className={'font-bold tabular-nums '+x.color}>{money.format(x.value/100)}</dd></div>)}
   </dl>
   <p className="text-xs text-muted-foreground">Movimentos registrados em bancos e caixas, pela data efetiva. Transferências próprias integram os fluxos brutos; variação de caixa não é lucro nem saldo atual.</p>
   {showChart&&<PersonalRealizedChart rows={visible.cash.movements}/>}
   <details className="rounded-xl border p-3"><summary className="cursor-pointer text-sm font-medium">Receitas e despesas por competência</summary><dl className="mt-2 grid gap-2 sm:grid-cols-2"><div><dt className="text-xs">Receitas nominais</dt><dd>{money.format(visible.economic.income)}</dd></div><div><dt className="text-xs">Despesas nominais</dt><dd>{money.format(visible.economic.expense)}</dd></div></dl><p className="mt-2 text-xs text-muted-foreground">Valores nominais das obrigações ativas, excluindo transferências próprias identificadas pelo contrato existente. Não equivalem a recebimentos ou pagamentos.</p></details>
   <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">Movimentações ({rows.length})</h4><select aria-label="Filtrar movimentos" className="rounded-md border bg-background p-2 text-xs" value={direction} onChange={e=>setDirection(e.target.value as typeof direction)}><option value="all">Todos</option><option value="in">Entradas</option><option value="out">Saídas</option></select></div>
   {rows.length===0?<p className="text-sm text-muted-foreground">Nenhum movimento registrado neste recorte.</p>:<div className="max-h-96 overflow-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-xs text-muted-foreground"><th className="p-2">Data</th><th className="p-2">Descrição / conta</th><th className="p-2 text-right">Valor</th></tr></thead><tbody>{rows.map(r=><tr key={r.id} className="border-b"><td className="p-2 whitespace-nowrap">{r.date.split('-').reverse().join('/')}</td><td className="p-2">{r.description}<div className="text-xs text-muted-foreground">{r.account}</div></td><td className={'p-2 text-right whitespace-nowrap tabular-nums '+(r.signed>0?'text-emerald-700':'text-red-700')}>{money.format(r.signed/100)}</td></tr>)}</tbody></table></div>}
  </>}
 </section>;
}
