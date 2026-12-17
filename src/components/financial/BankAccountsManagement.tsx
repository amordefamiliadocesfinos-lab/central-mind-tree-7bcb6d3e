import {useEffect,useMemo,useRef,useState} from 'react';
import {AlertCircle,ArrowRight,BarChart3,CheckCircle2,Clock3,FileWarning,Landmark,RefreshCw,Search,Upload} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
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

export function BankAccountsManagement({openRequest=0,inline=false,onImport,onIntegrity,onMovements}:{
 openRequest?:number;inline?:boolean;onImport?:()=>void;onIntegrity?:()=>void;onMovements?:()=>void;
}){
 const [open,setOpen]=useState(false),[accounts,setAccounts]=useState<BankAccount[]|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[selected,setSelected]=useState<string|null>(null),[form,setForm]=useState(empty),[saving,setSaving]=useState(false),[saveError,setSaveError]=useState('');
 const [filter,setFilter]=useState<Filter>('all'),[search,setSearch]=useState('');
 const generation=useRef(0),busy=useRef(false);
 const initialRequest=useRef(openRequest);
 useEffect(()=>{if(!inline&&openRequest!==initialRequest.current){initialRequest.current=openRequest;setOpen(true);}},[openRequest,inline]);
 const load=async()=>{
  const request=++generation.current;setLoading(true);setAccounts(null);setError('');
  try{
   const {data,error}=await (supabase.rpc as any)('list_fin_bank_account_management');
   if(error||!Array.isArray(data))throw Error(error?.message||'Consulta incompleta.');
   if(request===generation.current)setAccounts(data);
  }catch(e){if(request===generation.current)setError(e instanceof Error?e.message:'Não foi possível consultar contas.');}
  finally{if(request===generation.current)setLoading(false);}
 };
 useEffect(()=>{if(inline||open)void load();else{generation.current++;setSelected(null);setSaveError('');}},[inline,open]);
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
     <p className="text-sm text-[#60758e]">Posições registradas e conferência por conta. Diferença comparável exige saldos válidos na mesma data; não representa conciliação de cada movimento.</p>
    </div>
    <div className="flex flex-wrap gap-2">
     <Button type="button" size="sm" variant="outline" onClick={()=>void load()} disabled={loading||saving}><RefreshCw className="mr-1 h-4 w-4"/>Atualizar</Button>
     {onImport&&<Button type="button" size="sm" variant="outline" onClick={onImport}><Upload className="mr-1 h-4 w-4"/>Importar extrato</Button>}
     {onMovements&&<Button type="button" size="sm" variant="outline" onClick={onMovements}><ArrowRight className="mr-1 h-4 w-4"/>Movimentações</Button>}
    </div>
   </div>
   {loading&&<p role="status" className="rounded-xl bg-blue-50 p-3 text-sm text-[#174ea6]">Consultando posições bancárias…</p>}
   {error&&<div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><span>Consulta indisponível: {error}</span><Button type="button" variant="outline" size="sm" onClick={()=>void load()}>Tentar novamente</Button></div>}
   {accounts!==null&&<>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label="Indicadores de situação bancária">
     {([
       {label:'Contas consultadas',value:accounts.length,sub:'Total retornado na consulta',tone:'text-[#174ea6]',Icon:Landmark},
       {label:'Sem diferença',value:grouped.ok,sub:'Comparações válidas',tone:'text-emerald-700',Icon:CheckCircle2},
       {label:'Com divergência',value:grouped.difference,sub:'Exigem conferência',tone:'text-amber-700',Icon:AlertCircle},
       {label:'Parciais',value:grouped.partial,sub:'Sem comparabilidade final',tone:'text-blue-700',Icon:Clock3},
       {label:'Sem comparação',value:grouped.unavailable,sub:'Posição ou base insuficiente',tone:'text-slate-700',Icon:FileWarning}
     ] as const).map(({label,value,sub,tone,Icon})=><div key={label} className="rounded-2xl border border-[#e0e8f3] bg-white px-4 py-3 shadow-sm">
      <div className={'mb-2 flex items-center gap-2 text-xs font-medium '+tone}><Icon className="h-4 w-4"/>{label}</div>
      <p className="text-2xl font-bold tabular-nums text-[#233953]">{value}</p><p className="mt-1 text-[11px] text-[#64748b]">{sub}</p>
     </div>)}
    </div>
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
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#dbe5f4] bg-white p-3">
     <div className="relative min-w-[180px] flex-1"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#7590ae]"/><Input aria-label="Pesquisar conta bancária" placeholder="Pesquisar conta..." className="pl-9" value={search} onChange={e=>setSearch(e.target.value)}/></div>
     <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por situação">{([
       ['all','Todas'],['difference','Divergentes'],['partial','Parciais'],['unavailable','Sem comparação'],['ok','Sem diferença']
     ] as const).map(([key,label])=><Button key={key} type="button" size="sm" variant={filter===key?'default':'outline'} aria-pressed={filter===key} onClick={()=>setFilter(key)} className={filter===key?'bg-[#1a73e8] hover:bg-[#1769d6]':''}>{label}</Button>)}</div>
    </div>
    <p className="text-xs text-[#64748b]" role="status">Exibindo {shown.length} de {accounts.length} conta(s). Somente leitura até escolher Registrar posição.</p>
    {accounts.length===0&&<p className="rounded-xl border p-4 text-sm">Nenhuma conta bancária ativa encontrada.</p>}
    {accounts.length>0&&shown.length===0&&<p className="rounded-xl border p-4 text-sm">Nenhuma conta corresponde aos filtros escolhidos.</p>}
    <div className="grid items-start gap-3 xl:grid-cols-2">{shown.map(a=>{
     const status=classify(a),isComparable=comparable(a), bank=a.observation?.observed_balance??null,internal=a.internal_at_date;
     const scale=isComparable?Math.max(Math.abs(Number(bank)),Math.abs(Number(internal)),1):1;
     return <article key={a.id} className="min-w-0 space-y-3 rounded-2xl border border-[#dce6f3] bg-white p-4 shadow-[0_8px_24px_-22px_rgba(26,115,232,.55)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
       <h3 className="min-w-0 break-words text-sm font-semibold text-[#243d5a]">{a.name}</h3>
       <span className={'rounded-full border px-2.5 py-1 text-[11px] font-semibold '+statusTone[status]}>{statusLabels[status]}</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
       <div className="rounded-xl bg-[#f5f9ff] p-3"><p className="text-[11px] text-[#60758d]">Saldo registrado atual</p><strong className="text-base tabular-nums text-[#243d5a]">{money(a.current_balance)}</strong></div>
       <div className="rounded-xl bg-[#f5f9ff] p-3"><p className="text-[11px] text-[#60758d]">Último saldo informado pelo banco</p><strong className="text-base tabular-nums text-[#243d5a]">{money(bank)}</strong></div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5c718a]">
       <span>Posição: {day(a.observation?.observed_on??null)} · {a.observation?.cutoff_kind==='end_of_day'?'Fim do dia':a.observation?'Parcial':'Não registrada'}</span>
       <span>Abertura: {day(a.balance_opening_date)}</span>
      </div>
      {isComparable?<div className="rounded-xl border border-[#dce6f3] p-3">
       <div className="mb-2 flex flex-wrap justify-between gap-2 text-xs font-medium text-[#3e5b80]"><span>Banco × Core na mesma data</span><span className={status==='difference'?'text-amber-800':'text-emerald-800'}>Diferença: {money(a.difference)}</span></div>
       <div className="space-y-2">
        {([{label:'Banco',value:bank,color:'#1a73e8'},{label:'Core',value:internal,color:'#68a7dd'}] as const).map(item=><div key={item.label} className="grid grid-cols-[50px_minmax(0,1fr)_auto] items-center gap-2 text-xs">
         <span>{item.label}</span><div className="h-2.5 overflow-hidden rounded-full bg-[#e8f1fb]"><div className="h-full rounded-full" style={{backgroundColor:item.color,width:`${Math.abs(Number(item.value))/scale*100}%`}}/></div>
         <span className="tabular-nums">{money(item.value)}</span>
        </div>)}
       </div>
       <p className="mt-2 text-[11px] text-[#64748b]">Barras proporcionais à magnitude; sinais e valores exatos aparecem ao lado.</p>
      </div>:<div className="rounded-xl bg-[#f7f9fc] p-3 text-xs text-[#5c718a]">Saldo interno na data: {money(internal)}. {labels[a.comparison_status]??'Não há base suficiente para comparação.'}</div>}
      {a.observation&&<p className="break-words text-[11px] text-[#677b92]">Fonte da posição: {a.observation.source}</p>}
      <div className="flex flex-wrap gap-2">
       <Button type="button" variant="outline" size="sm" disabled={saving} onClick={()=>{setSelected(a.id);setForm(empty());setSaveError('');}}>Registrar posição</Button>
       {a.observation_count>0&&<span className="self-center text-xs text-[#60758e]">{a.observation_count} posição(ões) no histórico</span>}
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
      {a.observation_count>0&&<details className="rounded-xl border border-[#dce6f3] p-3"><summary className="cursor-pointer text-sm font-medium text-[#174ea6]">Histórico de posições ({a.observation_count})</summary>
       <p className="mt-2 text-xs text-[#64748b]">Até 30 registros mais recentes.</p>
       <div className="mt-2 divide-y divide-[#e4ebf6]">{a.history.map(o=><div key={o.id} className="py-2 text-xs"><div className="flex justify-between gap-2"><span className="font-medium">{day(o.observed_on)}</span><strong className="tabular-nums">{money(o.observed_balance)}</strong></div><p className="mt-1 break-words text-[#60758e]">{o.source} · {o.cutoff_kind==='end_of_day'?'Fim do dia':'Parcial'}</p></div>)}</div>
      </details>}
     </article>;
    })}</div>
   </>}
   {onIntegrity&&<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#dbe5f4] bg-[#f7faff] p-3"><p className="text-xs text-[#5b7190]">Conferências de integridade e importação usam as ferramentas oficiais já existentes.</p><Button size="sm" variant="outline" type="button" onClick={onIntegrity}>Verificar integridade</Button></div>}
  </section>;
 if(inline)return panel;
 return <><Button type="button" variant="outline" className="w-full justify-start gap-2" onClick={()=>setOpen(true)}><Landmark className="h-4 w-4"/>Gestão das contas bancárias</Button>
 <Dialog open={open} onOpenChange={v=>{if(!busy.current)setOpen(v)}}>
  <DialogContent className="max-h-[90dvh] max-w-5xl overflow-y-auto"><DialogHeader><DialogTitle>Gestão das contas bancárias</DialogTitle><DialogDescription>Conferência por posição bancária; não significa conciliação de movimentações.</DialogDescription></DialogHeader>{panel}</DialogContent>
 </Dialog></>;
}
