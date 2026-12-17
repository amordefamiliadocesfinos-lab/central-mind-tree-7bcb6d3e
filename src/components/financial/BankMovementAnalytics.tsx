import {useEffect,useMemo,useState} from 'react';
import {format} from 'date-fns';
import {Bar,BarChart,CartesianGrid,Cell,Pie,PieChart,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import {BarChart3,Check,ChevronDown,RefreshCw} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Popover,PopoverContent,PopoverTrigger} from '@/components/ui/popover';
import {supabase} from '@/integrations/supabase/client';
import {scopeBusinessQuery} from '@/lib/financial/businessContext';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {bankMovementAnalysis,type BankMovementRow,type BankMovementType} from '@/lib/financial/bankMovementAnalysis';
import {recordedBankBalances,type RecordedBankBalance} from '@/lib/financial/recordedBankBalances';
import {formatCurrency} from '@/lib/utils';

const palette=['#1a73e8','#0fb98f','#f59e0b','#8b5cf6','#e85a58','#18a5b9'];
const compact=(value:number)=>new Intl.NumberFormat('pt-BR',{notation:'compact',maximumFractionDigits:1}).format(value);
type Props={
 accounts:readonly RecordedBankBalance[];
 selectedAccountId:string;
 onSelectAccount:(accountId:string)=>void;
 startDate?:Date;
 endDate?:Date;
 refreshSignal?:number;
};
export function BankMovementAnalytics({accounts,selectedAccountId,onSelectAccount,startDate,endDate,refreshSignal=0}:Props){
 const [rows,setRows]=useState<BankMovementRow[]|null>(null);
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(true);
 const [reload,setReload]=useState(0);
 const [type,setType]=useState<BankMovementType>('all');
 const [categories,setCategories]=useState<string[]>([]);
 const [categorySearch,setCategorySearch]=useState('');
 const [display,setDisplay]=useState<'both'|'bar'|'pie'>('both');
 const start=startDate?format(startDate,'yyyy-MM-dd'):null;
 const end=endDate?format(endDate,'yyyy-MM-dd'):null;

 useEffect(()=>{
  const controller=new AbortController();
  setLoading(true);setRows(null);setError('');
  void (async()=>{
   try{
    const data=await readFinancialPages<BankMovementRow>(async(from,to)=>{
     let query=scopeBusinessQuery(supabase.from('financial_movements').select(`
      id, account_id, value, movement_date,
      entry:financial_entries!financial_movements_entry_id_fkey(
       id, type, category_id,
       category:financial_categories!financial_entries_category_id_fkey(id,name)
      )
     `,{count:'exact'}))
      .order('movement_date',{ascending:false}).order('created_at',{ascending:false}).order('id');
     if(start)query=query.gte('movement_date',start);
     if(end)query=query.lte('movement_date',end);
     const response=await query.range(from,to).abortSignal(controller.signal);
     return {...response,data:response.data as unknown as BankMovementRow[]|null};
    },controller.signal);
    if(!controller.signal.aborted)setRows(data);
   }catch(e){
    if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Movimentações indisponíveis.');
   }finally{if(!controller.signal.aborted)setLoading(false);}
  })();
  return()=>controller.abort();
 },[start,end,refreshSignal,reload]);

 useEffect(()=>{setCategories([]);},[selectedAccountId,type]);
 const model=useMemo(()=>{
  if(rows===null)return {summary:null,options:[] as {id:string;name:string}[],dataError:''};
  try{
   const base=bankMovementAnalysis(rows,accounts.map(a=>a.id),{accountId:selectedAccountId,type,categoryIds:[]});
   const summary=bankMovementAnalysis(rows,accounts.map(a=>a.id),{accountId:selectedAccountId,type,categoryIds:categories});
   return {summary,options:base.categoryOptions,dataError:''};
  }catch(e){
   return {summary:null,options:[] as {id:string;name:string}[],dataError:e instanceof Error?e.message:'Análise indisponível.'};
  }
 },[rows,accounts,selectedAccountId,type,categories]);
 const summary=model.summary;
 const balances=useMemo(()=>recordedBankBalances(accounts,selectedAccountId==='all'||accounts.some(a=>a.id===selectedAccountId)?selectedAccountId:'all'),[accounts,selectedAccountId]);
 useEffect(()=>{if(selectedAccountId!=='all'&&!accounts.some(a=>a.id===selectedAccountId))onSelectAccount('all');},[accounts,selectedAccountId,onSelectAccount]);
 const selectedAccount=selectedAccountId==='all'?'Todas as contas':accounts.find(a=>a.id===selectedAccountId)?.name??'Conta não localizada';
 const rowClass='flex min-w-0 flex-col gap-1 text-[11px] font-medium text-[#526a85]';
 const selectClass='h-8 max-w-full rounded-lg border border-[#cdddf0] bg-white px-2 text-xs font-medium text-[#254467] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1a73e8]';
 const barTitle=type==='all'?'Entradas e saídas por categoria':type==='receber'?'Entradas por categoria':'Saídas por categoria';
 const legendLabel=type==='all'?'Entradas + saídas (montante bruto)':type==='receber'?'Entradas realizadas':'Saídas realizadas';
 const empty=!summary||summary.total===0;
 return <section id="finux14-2-analytics" aria-label="Gráficos bancários interativos" className="scroll-mt-6 space-y-2.5 rounded-2xl border border-[#cddff6] bg-gradient-to-br from-white to-[#f4f9ff] p-3 shadow-[0_8px_24px_-22px_rgba(26,115,232,.45)] sm:p-4">
  <div className="flex flex-wrap items-end justify-between gap-2">
   <div className="min-w-[190px]">
    <h2 className="flex items-center gap-2 text-base font-extrabold text-[#174ea6]"><BarChart3 className="h-5 w-5"/>Análise bancária</h2>
    <p className="text-[11px] text-[#64748b]">Saldo registrado e movimentações no mesmo painel · posição e fluxo são leituras diferentes.</p>
   </div>
   <div className="flex flex-wrap items-end gap-2">
   <div className="min-w-[190px] flex flex-col gap-1 text-[11px] font-medium text-[#526a85]"><span>Visualização</span>
    <div className="flex h-8 items-center rounded-lg border border-[#cdddf0] bg-white p-0.5" role="group" aria-label="Escolher gráficos">
     {([['both','Ambos'],['bar','Barras'],['pie','Rosca']] as const).map(([value,label])=><button type="button" key={value} aria-pressed={display===value} onClick={()=>setDisplay(value)} className={`h-7 flex-1 rounded-md px-1 text-[11px] font-semibold ${display===value?'bg-[#1a73e8] text-white':'text-[#526a85] hover:bg-[#eaf3ff]'}`}>{label}</button>)}
    </div>
   </div>
    <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={()=>setReload(x=>x+1)} disabled={loading}><RefreshCw className="mr-1 h-3.5 w-3.5"/>Atualizar</Button>
   </div>
  </div>
  <div id="finux14-3-balance-first" className="space-y-2.5 bg-transparent px-0 pb-1 pt-0" aria-label="Resultado atual registrado nas contas">
   <div className="flex flex-wrap items-center justify-between gap-1.5">
    <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#174ea6]"><BarChart3 className="h-4 w-4"/>Saldo atual registrado</h3>
    <span className="text-[10px] font-medium text-[#637993]">Posição no Painel · não é saldo bancário conciliado</span>
   </div>
   <div className={display==='pie'?'grid grid-cols-1 gap-2.5':'grid gap-2.5 lg:grid-cols-[minmax(0,.72fr)_minmax(0,1.28fr)]'}>
    <div className="flex min-w-0 flex-col justify-center rounded-xl bg-gradient-to-r from-[#e8f2ff] to-[#f4f9ff] px-3 py-2.5">
     <span className="text-[11px] font-medium text-[#45688d]">{selectedAccountId==='all'?'Saldo registrado nas contas':'Saldo registrado na conta'}</span>
     <strong className="mt-0.5 break-words text-2xl font-extrabold tracking-tight text-[#153d79] tabular-nums">{balances.displayedTotal===null?'Não informado':formatCurrency(balances.displayedTotal)}</strong>
     <span className="mt-1 text-[11px] text-[#526f91]">{selectedAccountId==='all'?String(balances.displayedKnown)+' de '+String(balances.selected.length)+' conta(s) com posição registrada':balances.scopeLabel}</span>
     {balances.displayedMissing>0&&<span className="mt-1 text-[10px] font-semibold text-amber-800">{balances.displayedKnown>0?'Soma parcial: ':'Total indisponível: '}{balances.displayedMissing} conta(s) sem saldo registrado.</span>}
     <span className="mt-1 text-[10px] text-[#607b9b]">Inclui negativos. Não representa dinheiro confirmado ou disponível para gastar.</span>
    </div>
    {display!=='pie'&&<div className="min-w-0 rounded-xl border border-[#e1eaf6] bg-[#fbfdff] px-3 py-2" aria-label="Barras dos saldos atuais por conta">
     <h4 className="mb-1 text-[11px] font-semibold text-[#365c86]">Saldo registrado por conta · selecione para analisar</h4>
     <div className="max-h-[144px] space-y-1 overflow-y-auto pr-1" role="group" aria-label="Selecionar conta pelo gráfico de saldos">
      {balances.balances.map(a=><button type="button" key={a.id} title={a.name+' — '+(a.amount===null?'Não informado':formatCurrency(a.amount))} aria-label={'Analisar '+a.name+': saldo registrado '+(a.amount===null?'não informado':formatCurrency(a.amount))} aria-pressed={selectedAccountId===a.id} onClick={()=>onSelectAccount(a.id)} className={'grid w-full grid-cols-[minmax(70px,130px)_minmax(0,1fr)_auto] items-center gap-2 rounded-md px-1 py-0.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1a73e8] '+(selectedAccountId===a.id?'bg-[#e5f0ff] ring-1 ring-[#a3c8fc]':'hover:bg-[#edf5ff]')}>
       <span className="truncate text-[10px] font-semibold text-[#426080]">{a.name}</span>
       <span className="h-2 overflow-hidden rounded-full bg-[#e7eef9]">
        <span className={'block h-full rounded-full '+(a.amount===null?'bg-transparent':a.amount<0?'bg-[#dc765b]':'bg-[#287bd8]')} style={{width:a.amount===null||balances.maxMagnitude===0?'0%':String(Math.abs(a.amount)/balances.maxMagnitude*100)+'%'}}/>
       </span>
       <span className="min-w-[70px] text-right text-[10px] font-bold tabular-nums text-[#304f75]">{a.amount===null?'Sem dado':formatCurrency(a.amount)}</span>
      </button>)}
      {balances.balances.length===0&&<p className="text-xs text-[#617995]">Nenhuma conta bancária autorizada nesta consulta.</p>}
     </div>
    </div>}
   </div>
   <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Filtrar gráficos pelas contas e seus saldos">
    <button type="button" aria-pressed={selectedAccountId==='all'} onClick={()=>onSelectAccount('all')} className={'shrink-0 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1a73e8] '+(selectedAccountId==='all'?'border-[#1a73e8] bg-[#1a73e8] text-white':'border-[#cbdcf3] bg-white text-[#3b5d85] hover:bg-[#edf5ff]')}>Todas · {balances.allTotal===null?'Sem dado':formatCurrency(balances.allTotal)}{balances.missing>0?'*':''}</button>
    {balances.balances.map(a=><button type="button" key={a.id} title={a.name} aria-pressed={selectedAccountId===a.id} onClick={()=>onSelectAccount(a.id)} className={'shrink-0 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1a73e8] '+(selectedAccountId===a.id?'border-[#1a73e8] bg-[#1a73e8] text-white':'border-[#cbdcf3] bg-white text-[#3b5d85] hover:bg-[#edf5ff]')}>{a.name} · {a.amount===null?'Sem dado':formatCurrency(a.amount)}</button>)}
   </div>
  </div>
  <div className="h-px bg-[#d9e6f7]" aria-hidden="true"/>
  <div className="flex flex-wrap items-center justify-between gap-2">
   <h3 className="text-xs font-bold text-[#335e8a]">Movimentações por categoria</h3>
   <p className="text-[11px] text-[#64748b]">{start&&end?`De ${start.split('-').reverse().join('/')} a ${end.split('-').reverse().join('/')}`:'Período consultado'} · movimentos, não saldos.</p>
  </div>
  <div className="flex flex-wrap items-end gap-2">
   <label className={rowClass+' flex-[1_1_175px]'}><span>Conta</span>
    <select className={selectClass+' w-full'} value={selectedAccountId} onChange={e=>onSelectAccount(e.target.value)}>
     <option value="all">Todas as contas bancárias</option>
     {accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
    </select>
   </label>
   <label className={rowClass+' flex-[0_1_118px]'}><span>Tipo</span>
    <select className={selectClass+' w-full'} value={type} onChange={e=>setType(e.target.value as BankMovementType)}>
     <option value="all">Todos</option><option value="receber">Entradas</option><option value="pagar">Saídas</option>
    </select>
   </label>
   <div className={rowClass+' flex-[1_1_135px]'}><span>Categorias</span>
    <Popover>
     <PopoverTrigger asChild><Button type="button" variant="outline" size="sm" className="h-8 w-full justify-between rounded-lg border-[#cdddf0] px-2 text-xs font-medium text-[#254467]" aria-label="Selecionar categorias do gráfico">{categories.length?`${categories.length} selecionada(s)`:'Todas as categorias'}<ChevronDown className="h-3.5 w-3.5"/></Button></PopoverTrigger>
     <PopoverContent align="start" className="w-64 max-w-[90vw] p-2">
      <div className="mb-2 flex items-center justify-between text-xs font-semibold text-[#264365]"><span>Filtrar categorias</span><Button size="sm" variant="ghost" className="h-7 text-xs" onClick={()=>setCategories([])}>Todas</Button></div>
      <input className="mb-2 h-8 w-full rounded-md border px-2 text-xs" value={categorySearch} onChange={e=>setCategorySearch(e.target.value)} placeholder="Pesquisar categoria" aria-label="Pesquisar categoria"/>
      <div className="max-h-48 space-y-0.5 overflow-y-auto">
       {model.options.filter(c=>c.name.toLocaleLowerCase('pt-BR').includes(categorySearch.trim().toLocaleLowerCase('pt-BR'))).map(c=><button type="button" key={c.id} aria-pressed={categories.includes(c.id)} className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs text-[#294461] hover:bg-[#eaf3ff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1a73e8]" onClick={()=>setCategories(prev=>prev.includes(c.id)?prev.filter(id=>id!==c.id):[...prev,c.id])}><span className="min-w-0 break-words">{c.name}</span>{categories.includes(c.id)&&<Check className="h-3.5 w-3.5 text-[#1a73e8]"/>}</button>)}
       {model.options.length===0&&<p className="p-2 text-xs text-[#64748b]">Sem categorias nesta consulta.</p>}
      </div>
     </PopoverContent>
    </Popover>
   </div>

  </div>
  {(loading||error||model.dataError)&&<p role={error||model.dataError?'alert':'status'} className={`rounded-lg p-3 text-xs ${error||model.dataError?'border border-rose-200 bg-rose-50 text-rose-800':'bg-[#eaf3ff] text-[#174ea6]'}`}>{error||model.dataError||'Consultando movimentações para os gráficos…'}</p>}
  {!loading&&!error&&!model.dataError&&summary&&<>
   <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#566e8b]" role="status">
    <strong className="text-[#254467]">{selectedAccount}</strong>
    <span>{summary.movementCount} movimento(s)</span>
    <span className="font-semibold text-emerald-700">Entradas {formatCurrency(summary.entradas)}</span>
    <span className="font-semibold text-rose-700">Saídas {formatCurrency(summary.saidas)}</span>
   </div>
   {empty?<div className="flex min-h-28 items-center rounded-xl border border-dashed border-[#cbdcf1] bg-white p-4 text-sm text-[#60748e]">Sem movimentações com valor neste recorte. Ajuste conta, tipo, categorias ou período.</div>:
    <div className={`grid gap-3 ${display==='both'?'lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]':'grid-cols-1'}`}>
     {(display==='both'||display==='bar')&&<div className="min-w-0 rounded-xl border border-[#e0e9f5] bg-white p-2.5">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2"><h4 className="text-xs font-semibold text-[#294969]">{barTitle}</h4><div className="flex gap-3 text-[10px] text-[#60748e]">{type!=='pagar'&&<span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500"/>Entradas</span>}{type!=='receber'&&<span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-red-500"/>Saídas</span>}</div></div>
      <div role="img" aria-label={`Gráfico de barras de ${summary.distinctCategories} categorias. ${summary.movementCount} movimentos; entradas ${formatCurrency(summary.entradas)}; saídas ${formatCurrency(summary.saidas)}`} className="h-[188px] w-full">
       <ResponsiveContainer width="100%" height="100%">
        <BarChart data={summary.categories} layout="vertical" margin={{top:2,right:12,bottom:2,left:0}} barGap={2}>
         <CartesianGrid horizontal={false} stroke="#ecf1f9"/>
         <XAxis type="number" tick={{fontSize:10,fill:'#61758d'}} tickFormatter={compact} axisLine={false} tickLine={false}/>
         <YAxis type="category" dataKey="name" interval={0} width={display==='both'?116:176} tick={{fontSize:10,fill:'#4a607e'}} tickFormatter={v=>{const name=String(v),limit=display==='both'?13:23;return name.length>limit?name.slice(0,limit-1)+'…':name;}} axisLine={false} tickLine={false}/>
         <Tooltip formatter={(value,name)=>[formatCurrency(Number(value)),name==='entradas'?'Entradas':'Saídas']} labelFormatter={label=>String(label)}/>
         {type!=='pagar'&&<Bar dataKey="entradas" fill="#10b981" radius={[0,4,4,0]} maxBarSize={18}/>}
         {type!=='receber'&&<Bar dataKey="saidas" fill="#ef5454" radius={[0,4,4,0]} maxBarSize={18}/>}
        </BarChart>
       </ResponsiveContainer>
      </div>
     </div>}
     {(display==='both'||display==='pie')&&<div className="min-w-0 rounded-xl border border-[#e0e9f5] bg-white p-2.5">
      <h4 className="text-xs font-semibold text-[#294969]">Composição por categoria</h4>
      <div className={display==='pie'?'grid grid-cols-1 items-center gap-2 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]':'grid grid-cols-[minmax(120px,1fr)_minmax(130px,1fr)] items-center gap-1'}>
       <div className={display==='pie'?'mx-auto h-[190px] w-full max-w-[360px] min-w-0':'h-[180px] min-w-0'} role="img" aria-label={`Gráfico de rosca: ${legendLabel}; ${summary.distinctCategories} categorias, total de ${formatCurrency(summary.total)}`}>
        <ResponsiveContainer width="100%" height="100%">
         <PieChart>
          <Pie data={summary.categories.filter(c=>c.total>0)} dataKey="total" nameKey="name" innerRadius="48%" outerRadius="78%" paddingAngle={2} stroke="none">
           {summary.categories.filter(c=>c.total>0).map((c,i)=><Cell key={c.id} fill={palette[i%palette.length]}/>)}
          </Pie>
          <Tooltip formatter={(v)=>formatCurrency(Number(v))}/>
         </PieChart>
        </ResponsiveContainer>
       </div>
       <div className={display==='pie'?'grid min-w-0 grid-cols-1 gap-x-4 gap-y-2 text-[11px] text-[#516b86] sm:grid-cols-2':'min-w-0 space-y-1 text-[10px] text-[#516b86]'} aria-label="Legenda por categoria">
        {summary.categories.filter(c=>c.total>0).map((c,i)=><div key={c.id} className="flex items-start gap-1.5"><span className="mt-1 h-2 w-2 shrink-0 rounded-full" style={{background:palette[i%palette.length]}}/><span className="min-w-0 break-words">{c.name} <strong className="whitespace-nowrap">{(c.total/summary.total*100).toFixed(1)}%</strong></span></div>)}
       </div>
      </div>
      <p className="text-[10px] text-[#72839a]">{legendLabel}; não representa lucro nem saldo disponível.</p>
     </div>}
    </div>}
   <p className="text-[10px] leading-snug text-[#71839b]">Até 5 categorias + outras no gráfico. Movimentos realizados no período; transferências internas podem integrar os totais. Gráficos não confirmam conciliação bancária.</p>
  </>}
 </section>;
}
