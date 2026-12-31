import {useEffect,useMemo,useRef,useState} from 'react';
import {AlertCircle,ArrowRight,BarChart3,CheckCircle2,CircleHelp,Clock3,FileWarning,Landmark,RefreshCw,Search,Upload} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Popover,PopoverContent,PopoverTrigger} from '@/components/ui/popover';
import {bankMagnitudeBars,bankSparkline} from '@/lib/financial/bankCardVisuals';
import {BankMovementAnalytics} from './BankMovementAnalytics';
import {supabase} from '@/integrations/supabase/client';
import {moneyCents} from '@/lib/financial/manualMoney';
import {formatCurrency} from '@/lib/utils';

type Observation={id:string;observed_on:string;source:string;observed_balance:string;cutoff_kind:'end_of_day'|'intraday';recorded_at:string};
type BankAccount={id:string;name:string;current_balance:string|null;balance_opening_date:string|null;observation:Observation|null;internal_at_date:string|null;difference:string|null;comparison_status:string;observation_count:number;history:Observation[]};
type Status='ok'|'difference'|'partial'|'unavailable';
type Filter='all'|Status;
const money=(v:string|null)=>v===null?'Não informado':formatCurrency(Number(v),{maxDecimals:2});
const day=(v:string|null)=>v?v.split('-').reverse().join('/'):'Não informado';
const empty=()=>({date:'',source:'',balance:'',cutoff:'end_of_day' as 'end_of_day'|'intraday'});
const valid=(v:string|null|undefined):v is string=>v!==null&&v!==undefined&&v.trim()!==''&&Number.isFinite(Number(v));
const comparable=(a:BankAccount)=>a.comparison_status==='comparable'&&a.observation?.cutoff_kind==='end_of_day'&&valid(a.internal_at_date)&&valid(a.observation.observed_balance)&&valid(a.difference);
const classify=(a:BankAccount):Status=>{
 if(comparable(a))return Number(a.difference)===0?'ok':'difference';
 if(a.comparison_status==='intraday'||a.observation?.cutoff_kind==='intraday')return 'partial';
 return 'unavailable';
};
const statusLabels:Record<Status,string>={ok:'Comparável sem diferença',difference:'Diferença a conferir',partial:'Posição parcial',unavailable:'Sem comparação'};
const shortLabels:Record<Status,string>={ok:'Sem diferença',difference:'Divergente',partial:'Parcial',unavailable:'Sem comparação'};
const statusTone:Record<Status,string>={
 ok:'bg-emerald-50 text-emerald-800 border-emerald-200',
 difference:'bg-amber-50 text-amber-800 border-amber-200',
 partial:'bg-blue-50 text-blue-800 border-blue-200',
 unavailable:'bg-slate-100 text-slate-700 border-slate-200'
};
const statusColors:Record<Status,string>={ok:'#34a37a',difference:'#e6a23c',partial:'#5796df',unavailable:'#a0adbd'};
const labels:Record<string,string>={
 no_observation:'Sem posição bancária registrada.',
 intraday:'Posição parcial: não permite comparação automática com saldo interno do fim do dia.',
 no_baseline:'Data anterior à abertura ou saldo de abertura indisponível.',
 ledger_drift:'Saldo interno inconsistente ou movimento sem data/origem válida; conferir o extrato antes de comparar.',
 comparable:'Saldos do banco e do Core avaliados até o fim do mesmo dia. Isto não certifica conciliação das movimentações.'
};

export function BankAccountsManagement({inline=false,onIntegrity,onMovements,onTransfer,startDate,endDate,refreshRevision=0}:{
 inline?:boolean;refreshRevision?:number;onIntegrity?:()=>void;onMovements:(id:string)=>void;onTransfer:(id:string)=>void;startDate?:Date;endDate?:Date;
}){
 const [open,setOpen]=useState(false),[accounts,setAccounts]=useState<BankAccount[]|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[selected,setSelected]=useState<string|null>(null),[form,setForm]=useState(empty),[saving,setSaving]=useState(false),[saveError,setSaveError]=useState('');
 const [filter,setFilter]=useState<Filter>('all'),[search,setSearch]=useState('');
 const [chartAccount,setChartAccount]=useState('all');
 const generation=useRef(0),busy=useRef(false);
 const [charts,setCharts]=useState(false);
 const load=async()=>{
  const request=++generation.current;setLoading(true);setAccounts(null);setError('');
  try{
   const {data,error}=await (supabase.rpc as any)('list_fin_bank_account_management');
   if(error||!Array.isArray(data))throw Error(error?.message||'Consulta incompleta.');
   if(request===generation.current)setAccounts(data);
  }catch(e){if(request===generation.current)setError(e instanceof Error?e.message:'Não foi possível consultar contas.');}
  finally{if(request===generation.current)setLoading(false);}
 };
 useEffect(()=>{if(inline||open)void load();else{generation.current++;setSelected(null);setSaveError('');}},[inline,open,refreshRevision]);
 const save=async()=>{
  if(!selected||busy.current)return;
  setSaveError('');busy.current=true;setSaving(true);
  try{
   const raw=form.balance.trim(),negative=raw.startsWith('-'),cents=moneyCents(negative?raw.slice(1):raw);
   if(cents===null)throw Error('Informe o saldo em centavos, inclusive zero ou negativo quando comprovado.');
   if(!form.date||!form.source.trim())throw Error('Informe data e fonte.');
   const {data,error}=await (supabase.rpc as any)('record_fin_bank_account_observation',{p_account_id:selected,p_observed_on:form.date,p_source:form.source.trim(),p_observed_balance:(negative?-cents:cents)/100,p_cutoff_kind:form.cutoff});
   if(error||typeof data!=='string')throw Error(error?.message||'Gravação não confirmada. Consulte o histórico antes de repetir.');
   setSelected(null);await load();
  }catch(e){setSaveError(e instanceof Error?e.message:'Gravação não confirmada.');}
  finally{busy.current=false;setSaving(false);}
 };
 const grouped=useMemo(()=>{
  const counts:Record<Status,number>={ok:0,difference:0,partial:0,unavailable:0};
  for(const a of accounts??[])counts[classify(a)]++;
  return counts;
 },[accounts]);
 const shown=useMemo(()=>(accounts??[]).filter(a=>(filter==='all'||classify(a)===filter)&&a.name.toLocaleLowerCase('pt-BR').includes(search.trim().toLocaleLowerCase('pt-BR'))).sort((a,b)=>{
  const rank:Record<Status,number>={difference:0,partial:1,unavailable:2,ok:3};
  return rank[classify(a)]-rank[classify(b)]||a.name.localeCompare(b.name,'pt-BR');
 }),[accounts,filter,search]);
 const differences=useMemo(()=>(accounts??[]).filter(a=>classify(a)==='difference').sort((a,b)=>Math.abs(Number(b.difference))-Math.abs(Number(a.difference))),[accounts]);
 const maxDifference=Math.max(0,...differences.map(a=>Math.abs(Number(a.difference))));
 const panel=<section className="space-y-4" aria-label="Gestão das contas bancárias" id="finux14-banks">
   <div className="flex flex-wrap items-start justify-between gap-3">
    <div className="max-w-2xl">
     <div className="mb-1 flex items-center gap-2 text-[#174ea6]"><Landmark className="h-5 w-5" aria-hidden="true"/><h2 className="text-xl font-semibold text-[#233953]">Gestão bancária</h2></div>
     <p className="text-sm text-[#60758e]">Compare posições da mesma data. A conciliação de cada movimento fica no extrato.</p>
    </div>
    <div className="flex flex-wrap gap-2">
     <Button type="button" size="sm" variant="outline" onClick={()=>void load()} disabled={loading||saving}><RefreshCw className="mr-1 h-4 w-4"/>Atualizar</Button>
    </div>
   </div>
   {loading&&<p role="status" className="rounded-xl bg-blue-50 p-3 text-sm text-[#174ea6]">Consultando posições bancárias…</p>}
   {error&&<div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><span>Consulta indisponível: {error}</span><Button type="button" variant="outline" size="sm" onClick={()=>void load()}>Tentar novamente</Button></div>}
   {accounts!==null&&<>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" aria-label="Indicadores de situação bancária">
     {([
       ['all','Todas',accounts.length,Landmark,'text-blue-700'],
       ['difference','Divergentes',grouped.difference,AlertCircle,'text-amber-700'],
       ['partial','Parciais',grouped.partial,Clock3,'text-blue-700'],
       ['unavailable','Sem comparação',grouped.unavailable,FileWarning,'text-slate-600'],
       ['ok','Sem diferença',grouped.ok,CheckCircle2,'text-emerald-700'],
     ] as const).map(([key,label,value,Icon,tone])=><button type="button" key={key}
        className="flex min-h-12 min-w-0 flex-wrap items-center justify-between gap-1 rounded-xl border bg-card px-3 py-2 text-left last:col-span-2 aria-pressed:border-blue-500 aria-pressed:bg-blue-50 sm:last:col-span-1"
        aria-pressed={filter===key} onClick={()=>setFilter(key)}>
       <span className={'flex items-center gap-1 text-xs font-medium '+tone}><Icon className="size-4 shrink-0"/>{label}</span>
       <strong className="text-lg tabular-nums text-slate-800">{value}</strong>
     </button>)}
    </div>
    <div className="flex flex-wrap items-center gap-2">
     <div className="relative min-w-[160px] flex-1"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground"/>
       <Input aria-label="Pesquisar conta" placeholder="Pesquisar conta" className="pl-9" value={search} onChange={e=>setSearch(e.target.value)}/>
     </div>
     <Button type="button" variant="outline" aria-expanded={charts} onClick={()=>setCharts(v=>!v)}><BarChart3/>{charts?'Recolher gráficos':'Ver gráficos'}</Button>
    </div>
    {charts&&<div className="min-w-0 space-y-3">
     <BankMovementAnalytics accounts={accounts.map(a=>({id:a.id,name:a.name,current_balance:a.current_balance}))} selectedAccountId={chartAccount} onSelectAccount={setChartAccount} startDate={startDate} endDate={endDate} refreshSignal={refreshRevision}/>
     {chartAccount!=='all'&&accounts.some(a=>a.id===chartAccount)&&<Button variant="outline" onClick={()=>onMovements(chartAccount)}>Abrir extrato desta conta<ArrowRight/></Button>}
    {accounts.length>0&&<div className="rounded-2xl border border-[#dbe5f4] bg-white p-4">
     <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 text-sm font-semibold text-[#233953]"><BarChart3 className="h-4 w-4 text-[#1a73e8]"/>Distribuição por situação</h3><span className="text-xs text-[#64748b]">Contas, não valores monetários</span></div>
     <div role="img" aria-label={`Distribuição de ${accounts.length} contas: ${grouped.ok} sem diferença, ${grouped.difference} com divergência, ${grouped.partial} parciais e ${grouped.unavailable} sem comparação`} className="flex h-3 w-full overflow-hidden rounded-full bg-[#eaf0f8]">
       {(['ok','difference','partial','unavailable'] as const).filter(k=>grouped[k]>0).map(k=><span key={k} style={{width:`${grouped[k]/accounts.length*100}%`,backgroundColor:statusColors[k]}}/>)}
     </div>
     <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#516781]">{(['ok','difference','partial','unavailable'] as const).map(k=><span key={k} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{background:statusColors[k]}}/>{shortLabels[k]}: {grouped[k]}</span>)}</div>
    </div>}
    <div className="rounded-2xl border border-[#dbe5f4] bg-white p-4">
     <h3 className="mb-1 text-sm font-semibold text-[#233953]">Diferenças que merecem atenção</h3>
     <p className="mb-3 text-xs text-[#64748b]">Barras de magnitude absoluta, apenas entre posições comparáveis. As datas podem variar entre contas; não somar como caixa ou conciliação.</p>
     {differences.length===0?<p className="text-sm text-[#60758e]">Não há diferenças comparáveis registradas nesta consulta.</p>:
       <div className="space-y-3">{differences.slice(0,8).map(a=><div key={a.id}>
         <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs"><span className="font-medium text-[#304761]">{a.name} · {day(a.observation?.observed_on??null)}</span><span className="font-semibold tabular-nums text-amber-800">{money(a.difference)} (banco − Core)</span></div>
         <div className="h-2 overflow-hidden rounded-full bg-[#f2f4f8]"><div className="h-2 rounded-full bg-amber-500" style={{width:`${maxDifference>0?Math.max(2,Math.abs(Number(a.difference))/maxDifference*100):0}%`}}/></div>
       </div>)}</div>}
    </div>
    </div>}
    {(filter!=='all'||search)&&<p className="text-xs text-muted-foreground" role="status">Exibindo {shown.length} de {accounts.length} contas. <button className="underline" onClick={()=>{setSearch('');setFilter('all');}}>Limpar filtros</button></p>}
    {accounts.length===0&&<p className="rounded-xl border p-4 text-sm">Nenhuma conta bancária ativa encontrada.</p>}
    {accounts.length>0&&shown.length===0&&<p className="rounded-xl border p-4 text-sm">Nenhuma conta corresponde aos filtros escolhidos.</p>}
    <div className="space-y-2.5" aria-label="Contas bancárias">{shown.map(a=>{
     const status=classify(a),isComparable=comparable(a),bank=a.observation?.observed_balance??null,internal=a.internal_at_date;
     const spark=bankSparkline(a.history);
     const bars=bankMagnitudeBars(a.current_balance,bank,internal,isComparable);
     return <article key={a.id} className={`min-w-0 rounded-2xl border border-[#d7e4f5] border-l-4 ${status==='difference'?'border-l-amber-500':status==='partial'?'border-l-[#3987dc]':status==='ok'?'border-l-emerald-500':'border-l-[#95a9c2]'} bg-gradient-to-r from-white via-white to-[#f4f9ff] p-3 shadow-[0_8px_24px_-20px_rgba(26,115,232,.48)] sm:px-4`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
       <div className="flex min-w-0 items-center gap-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#e8f2ff] text-[#1769cc]"><Landmark className="h-5 w-5" aria-hidden="true"/></span>
        <h3 className="min-w-0 break-words text-lg font-extrabold tracking-tight text-[#183b67] sm:text-xl">{a.name}</h3>
       </div>
       <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" className="h-8 border-[#bdd4f4] px-2 text-[11px] font-semibold text-[#174ea6]" onClick={()=>{setCharts(true);setChartAccount(a.id);requestAnimationFrame(()=>document.getElementById("finux14-2-analytics")?.scrollIntoView({behavior:"smooth",block:"start"}));}}>Analisar</Button>
        <span className={'rounded-full border px-2.5 py-1 text-[11px] font-semibold '+statusTone[status]}>{statusLabels[status]}</span>
        <Popover>
         <PopoverTrigger asChild><Button type="button" variant="outline" size="icon" className="h-8 w-8 shrink-0 rounded-full border-[#c9dcf4] text-[#174ea6] hover:bg-[#eaf3ff]" aria-label={`Explicação e origem dos dados de ${a.name}`} title="Entenda este card"><CircleHelp className="h-4 w-4" aria-hidden="true"/></Button></PopoverTrigger>
         <PopoverContent align="end" className="max-h-[70vh] w-80 max-w-[90vw] space-y-2 overflow-y-auto text-xs text-[#425979]">
          <h4 className="text-sm font-bold text-[#174ea6]">Entenda esta conta</h4>
          <p><strong>Saldo registrado atual:</strong> posição armazenada no Painel Central; não significa saldo conciliado.</p>
          <p><strong>Saldo informado pelo banco:</strong> última observação cadastrada de extrato ou fonte informada; pode ser parcial ou de outra data.</p>
          <p><strong>Situação:</strong> {labels[a.comparison_status]??'A consulta não forneceu base completa de comparação.'}</p>
          <p><strong>Data da última observação:</strong> {day(a.observation?.observed_on??null)} ({a.observation?.cutoff_kind==='end_of_day'?'final do dia':a.observation?'parcial':'não informada'}).</p>
          <p><strong>Data de abertura:</strong> {day(a.balance_opening_date)}.</p>
          <p><strong>Fonte:</strong> <span className="break-all">{a.observation?.source??'Não informada'}</span></p>
          <p><strong>Saldo interno da mesma data:</strong> {money(a.internal_at_date)}.</p>
          {isComparable&&<p><strong>Diferença (banco − Core):</strong> {money(a.difference)}. Mesmo sem diferença, isto não certifica conciliação dos movimentos.</p>}
          <p><strong>Mini-histórico:</strong> até seis observações reais em sequência. A distância entre pontos não representa tempo uniforme.</p>
          <p><strong>Barras:</strong> mostram magnitudes absolutas; confira os números e sinais. {isComparable?'Banco e Core são comparáveis na mesma data.':'Registrado atual e banco têm referências distintas; barras não demonstram conciliação nem diferença comprovada.'}</p>
         </PopoverContent>
        </Popover>
       </div>
      </div>
      <div className="grid min-w-0 items-center gap-3 md:grid-cols-2">
       <div className="grid min-w-0 grid-cols-2 gap-2" aria-label={`Valores principais de ${a.name}`}>
        <div className="min-w-0 rounded-xl border border-[#dfebfa] bg-[#eef6ff] px-3 py-2.5">
         <p className="text-xs font-medium leading-tight text-[#486988]">Saldo registrado</p>
         <strong className="mt-2 block break-words text-lg font-extrabold leading-tight tracking-tight text-[#173e78] tabular-nums sm:text-xl">{money(a.current_balance)}</strong>
        </div>
        <div className="min-w-0 rounded-xl border border-[#d9ebe8] bg-[#effaf7] px-3 py-2.5">
         <p className="text-xs font-medium leading-tight text-[#406f70]">Saldo do banco</p>
         <strong className="mt-2 block break-words text-lg font-extrabold leading-tight tracking-tight text-[#15695d] tabular-nums sm:text-xl">{money(bank)}</strong>
        </div>
       </div>
       <div className="flex flex-wrap items-center gap-2 md:justify-end">
        {isComparable&&status==='difference'&&<span className="mr-auto text-sm font-semibold text-amber-800">Diferença {money(a.difference)}</span>}
        <Button type="button" variant="outline" onClick={()=>onTransfer(a.id)}>Transferir</Button>
        <Button type="button" className="bg-blue-700 text-white hover:bg-blue-800" onClick={()=>onMovements(a.id)}>Ver extrato <ArrowRight/></Button>
       </div>
      </div>
      <details className="mt-2">
       <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Histórico e comparação de saldos</summary>
       <div className="mt-2 grid gap-2 sm:grid-cols-2">
       <div className="min-w-0 rounded-xl border border-[#e0e9f5] bg-white px-3 py-2" aria-label={`Mini-histórico da conta ${a.name}`}>
        <p className="text-xs font-semibold text-[#496380]">Mini-histórico</p>
        {spark?<svg viewBox="0 0 160 50" preserveAspectRatio="none" className="mt-1 h-12 w-full" role="img" aria-label={`Sequência de ${spark.points.length} posições bancárias reais; valores entre ${formatCurrency(spark.min)} e ${formatCurrency(spark.max)}`}>
         <polyline points={spark.line} fill="none" stroke="#1a73e8" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/>
         {spark.points.map(point=><circle key={point.id} cx={point.x} cy={point.y} r="3" fill="#1a73e8" stroke="white" strokeWidth="1"/>)}
        </svg>:<p className="flex h-12 items-center text-xs text-[#6a7b91]">Histórico insuficiente</p>}
        <p className="text-[10px] text-[#6c7e91]">{spark?`${spark.points.length} últimas posições`:'Mínimo de 2 posições reais'}</p>
       </div>
       <div className="min-w-0 rounded-xl border border-[#e0e9f5] bg-white px-3 py-2">
        <p className="text-xs font-semibold text-[#496380]">{bars.mode==='same-day'?'Barras · mesma data':'Barras · referência distinta'}</p>
        <div className="mt-2 space-y-2">{bars.bars.map((bar,i)=><div key={bar.key}>
         <div className="mb-0.5 flex justify-between gap-2 text-[10px] text-[#58708e]"><span>{bar.label}</span><strong className="tabular-nums text-[#243d60]">{money(bar.raw)}</strong></div>
         <div className="h-2 overflow-hidden rounded-full bg-[#e9eff8]"><div className={`h-full rounded-full ${i===0?'bg-[#1a73e8]':'bg-[#27a7a0]'}`} style={{width:`${bar.width}%`}}/></div>
        </div>)}</div>
       </div>
       </div>
      </details>
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
       <span className="text-[11px] text-[#687d94]">Posição: {day(a.observation?.observed_on??null)} · {a.observation?.cutoff_kind==='end_of_day'?'Fim do dia':a.observation?'Parcial':'Não informada'}</span>
       <Button type="button" variant="outline" size="sm" className="h-8 border-[#c9dbf3] text-[#174ea6]" disabled={saving} onClick={()=>{setSelected(a.id);setForm(empty());setSaveError('');}}>Registrar posição</Button>
      </div>
      {selected===a.id&&<form className="space-y-3 rounded-xl border border-[#b7d1f3] bg-[#f7fbff] p-3" onSubmit={e=>{e.preventDefault();void save();}}>
       <h4 className="text-sm font-semibold text-[#174ea6]">Registrar posição — {a.name}</h4>
       <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div><Label htmlFor={`bank-date-${a.id}`}>Data da observação</Label><Input id={`bank-date-${a.id}`} type="date" value={form.date} disabled={saving} onChange={e=>setForm(v=>({...v,date:e.target.value}))}/></div>
        <div><Label htmlFor={`bank-balance-${a.id}`}>Saldo informado (R$)</Label><Input id={`bank-balance-${a.id}`} inputMode="decimal" value={form.balance} disabled={saving} onChange={e=>setForm(v=>({...v,balance:e.target.value}))}/></div>
        <div><Label htmlFor={`bank-source-${a.id}`}>Fonte</Label><Input id={`bank-source-${a.id}`} value={form.source} maxLength={500} disabled={saving} onChange={e=>setForm(v=>({...v,source:e.target.value}))}/></div>
        <div><Label htmlFor={`bank-cutoff-${a.id}`}>Tipo de posição</Label><select id={`bank-cutoff-${a.id}`} className="h-10 w-full rounded-md border bg-white px-2" value={form.cutoff} disabled={saving} onChange={e=>setForm(v=>({...v,cutoff:e.target.value as typeof v.cutoff}))}><option value="end_of_day">Saldo final do dia (extrato)</option><option value="intraday">Consulta parcial</option></select></div>
       </div>
       <p className="text-xs text-[#61758f]">O saldo final só deve ser registrado para um dia já encerrado. A gravação não realiza conciliação nem altera o caixa.</p>
       {saveError&&<p role="alert" className="text-sm text-rose-700">{saveError}</p>}
       <div className="flex flex-wrap gap-2"><Button type="submit" disabled={saving}>{saving?'Registrando…':'Salvar posição'}</Button><Button type="button" variant="outline" disabled={saving} onClick={()=>setSelected(null)}>Cancelar</Button></div>
      </form>}
      {a.observation_count>0&&<details className="mt-2.5 rounded-xl border border-[#dce6f3] bg-[#f8fbff] p-2.5"><summary className="cursor-pointer text-xs font-semibold text-[#174ea6]">Histórico de posições ({a.observation_count})</summary>
       <p className="mt-2 text-xs text-[#64748b]">Até 30 registros mais recentes.</p>
       <div className="mt-2 divide-y divide-[#e4ebf6]">{(a.history??[]).map(o=><div key={o.id} className="py-2 text-xs"><div className="flex justify-between gap-2"><span className="font-medium">{day(o.observed_on)}</span><strong className="tabular-nums">{money(o.observed_balance)}</strong></div><p className="mt-1 break-words text-[#60758e]">{o.source} · {o.cutoff_kind==='end_of_day'?'Fim do dia':'Parcial'}</p></div>)}</div>
      </details>}
     </article>;
    })}</div>
   </>}
   {onIntegrity&&<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#dbe5f4] bg-[#f7faff] p-3"><p className="text-xs text-[#5b7190]">Revisar vínculos e inconsistências dos lançamentos.</p><Button size="sm" variant="outline" type="button" onClick={onIntegrity}>Verificar integridade</Button></div>}
  </section>;
 if(inline)return panel;
 return <><Button type="button" variant="outline" className="w-full justify-start gap-2" onClick={()=>setOpen(true)}><Landmark className="h-4 w-4"/>Gestão das contas bancárias</Button>
 <Dialog open={open} onOpenChange={v=>{if(!busy.current)setOpen(v)}}>
  <DialogContent className="max-h-[90dvh] max-w-5xl overflow-y-auto"><DialogHeader><DialogTitle>Gestão das contas bancárias</DialogTitle><DialogDescription>Conferência por posição bancária; não significa conciliação de movimentações.</DialogDescription></DialogHeader>{panel}</DialogContent>
 </Dialog></>;
}
