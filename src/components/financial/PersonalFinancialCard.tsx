import { useEffect, useState } from 'react';
import { PersonalBankImport } from './PersonalBankImport';
import { PersonalCardImport } from './PersonalCardImport';
import { PersonalTransferReview } from './PersonalTransferReview';
import { PersonalCompositeHistory } from './PersonalCompositeHistory';
import { PersonalCatalogForm } from './PersonalCatalogForm';
import { PersonalOpeningEdit } from './PersonalOpeningEdit';
import { PersonalPeriodFlow } from './PersonalPeriodFlow';
import { PersonalCashProjection } from './PersonalCashCharts';
import { PersonalObligations } from './PersonalObligations';
import { UserRound, Wallet, ArrowDownLeft, ArrowUpRight, CalendarClock, Landmark, CreditCard } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { readPersonalContexts, readSelectedContextPosition } from '@/lib/financial/contextPositionSource';
import { defaultPersonalContextId, type PersonalContext } from '@/lib/financial/personalContextCatalog';

const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const localDay=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
type Result=Awaited<ReturnType<typeof readSelectedContextPosition>>;
export type PersonalFinanceSection = 'overview' | 'analysis' | 'pagar' | 'receber' | 'bank-import' | 'card-import' | 'transfers' | 'history' | 'catalog';
export function PersonalFinancialCard({contextId,section='overview',onContextNameResolved}:{contextId?:string;section?:PersonalFinanceSection;onContextNameResolved?:(name:string)=>void}={}){
 const [contexts,setContexts]=useState<PersonalContext[]|null>(null);
 const [selected,setSelected]=useState('');
 const [result,setResult]=useState<Result|null>(null);
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(false);
 const [revision,setRevision]=useState(0);
 const [positionRevision,setPositionRevision]=useState(0);
 const [importNotice,setImportNotice]=useState('');
 useEffect(()=>{
  let active=true;
  const sub=supabase.auth.onAuthStateChange((event)=>{
   if(active&&(event==='SIGNED_OUT'||event==='SIGNED_IN'||event==='USER_UPDATED')){
    setContexts(null);setSelected('');setResult(null);setError('');setImportNotice('');setRevision(v=>v+1);
   }
  });
  return ()=>{active=false;sub.data.subscription.unsubscribe();};
 },[]);
 useEffect(()=>{
  const controller=new AbortController();
  setContexts(null);setSelected('');setResult(null);setError('');setLoading(false);setImportNotice('');
  readPersonalContexts(controller.signal).then(rows=>{if(!controller.signal.aborted){setContexts(rows);setSelected(contextId ? (rows.some(c=>c.id===contextId)?contextId:'') : defaultPersonalContextId(rows));}})
   .catch(()=>{if(!controller.signal.aborted)setError('Não foi possível consultar os contextos pessoais autorizados.');});
  return ()=>controller.abort();
 },[revision,contextId]);
 useEffect(()=>{
  const controller=new AbortController();
  setResult(prev=>prev?.contextId===selected?prev:null);setLoading(false);
  if(!selected||!contexts?.some(c=>c.id===selected))return ()=>controller.abort();
  setError('');setLoading(true);
  readSelectedContextPosition(selected,localDay(),controller.signal,true)
   .then(data=>{if(!controller.signal.aborted&&data.contextId===selected)setResult(data);})
   .catch(()=>{if(!controller.signal.aborted)setError('Não foi possível confirmar a posição financeira pessoal.');})
   .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return ()=>controller.abort();
 },[selected,contexts,revision,positionRevision]);
 const selectedAuthorized=Boolean(selected&&contexts?.some(c=>c.id===selected));
 useEffect(()=>{
  onContextNameResolved?.(contextId && selectedAuthorized ? (contexts?.find(c=>c.id===selected)?.name || '') : '');
 },[contextId,selectedAuthorized,selected,contexts,onContextNameResolved]);
 const sectionTitles:Record<PersonalFinanceSection,string>={overview:'Visão geral pessoal',analysis:'Fluxo de caixa e análises',pagar:'Lançamentos a pagar',receber:'Lançamentos a receber','bank-import':'Importar e conciliar extratos','card-import':'Importar compras de cartão','transfers':'Conferir transferências','history':'Histórico e reversões','catalog':'Lançamentos e cadastros'};
 const visible=selectedAuthorized&&result?.contextId===selected?result.position:null;
 return <article className="min-w-0 rounded-[22px] border border-[#dce6f4] bg-white p-4 shadow-[0_9px_22px_-20px_rgba(23,78,166,.3)] sm:col-span-2">
  <div className="flex items-center gap-3">
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e8f0fe] text-[#1a73e8]"><UserRound className="h-5 w-5" aria-hidden="true"/></span>
    <div>
      <h2 className="text-base font-semibold text-[#233953]">{contextId?sectionTitles[section]:'Pessoal'}</h2>
      <p className="mt-0.5 text-xs text-[#667a95]">Receitas, despesas e compromissos individuais</p>
    </div>
  </div>
  {contextId&&contexts&&!contexts.some(c=>c.id===contextId)&&<p role="alert" className="mt-3 text-sm text-destructive">Contexto não autorizado ou indisponível nesta sessão.</p>}
 {error?<p role="alert" className="mt-3 text-sm text-destructive">{error}</p>:contexts===null?<p role="status" className="mt-3 text-sm text-muted-foreground">Conferindo contextos autorizados…</p>:contexts.length===0?<p className="mt-3 text-sm text-muted-foreground">Nenhum contexto pessoal ativo autorizado. Cadastro ainda não habilitado.</p>:contextId?null:<label className="mt-3 block text-sm">Operação pessoal<select className="mt-1 block w-full rounded-md border bg-background p-2" value={selected} onChange={e=>{setResult(null);setImportNotice('');setSelected(e.target.value);}}>
    <option value="">Selecione o contexto</option>{contexts.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
  </select></label>}
  {importNotice&&<p role="status" className="mt-3 text-sm">{importNotice}</p>}
  {loading&&<p role="status" className="mt-3 text-sm">Consultando posição registrada…</p>}
  {visible&&!error&&section==='overview'&&<section aria-label="Indicadores da posição pessoal" className="mt-4 space-y-4">
   <p className="rounded-xl bg-[#f4f8ff] px-3 py-2 text-xs text-[#496687]">Posição registrada do contexto autorizado, não saldo bancário confirmado. Cartões de crédito não compõem a disponibilidade.</p>
   <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
    {([
      {label:'Disponibilidade registrada',value:visible.cash,Icon:Wallet,background:'bg-gradient-to-br from-[#f9fcff] to-[#e8f3ff]',accent:'bg-[#e5f0ff] text-[#1976d2]',description:'Posição registrada · não conciliada'},
      {label:'A receber',value:visible.receivable,Icon:ArrowDownLeft,background:'bg-gradient-to-br from-[#f9fffc] to-[#e7f9ef]',accent:'bg-[#ddf9eb] text-[#168455]',description:'Compromissos do contexto'},
      {label:'A pagar',value:visible.payable,Icon:ArrowUpRight,background:'bg-gradient-to-br from-[#fffdf9] to-[#fff0e2]',accent:'bg-[#fff0e1] text-[#dc7833]',description:'Compromissos do contexto'},
      {label:'Vencido a pagar',value:visible.overduePayable,Icon:CalendarClock,background:'bg-gradient-to-br from-[#fffafb] to-[#fff0f1]',accent:'bg-[#ffe6e9] text-[#c84b5b]',description:'Vencimentos registrados'},
    ] as const).map(({label,value,Icon,background,accent,description})=>
     <div key={label} className={'min-w-0 rounded-2xl border border-[#e0e9f6] p-4 shadow-[0_10px_22px_-18px_rgba(36,83,146,.3)] '+background}>
      <dt className="flex flex-col gap-2">
       <span className={'flex h-9 w-9 items-center justify-center rounded-xl '+accent}><Icon className="h-5 w-5" aria-hidden="true"/></span>
       <span className="text-xs font-medium text-[#53687f]">{label}</span>
      </dt>
      <dd className="mt-1 text-xl font-bold tabular-nums tracking-tight text-[#1f3047]">{money.format(value)}</dd>
      <p className="mt-2 text-[11px] text-[#718198]">{description}</p>
     </div>)}
   </dl>
   <PersonalPeriodFlow key={'period-flow:'+selected} contextId={selected} revision={positionRevision}/>
   <div className="rounded-2xl border border-[#e0e9f6] bg-white p-4">
    <div className="mb-3 flex items-center gap-2">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e8f0fe] text-[#1a73e8]"><Landmark className="h-5 w-5" aria-hidden="true"/></span>
      <div><h3 className="text-sm font-semibold text-[#233953]">Contas e cartões ativos</h3>
       <p className="text-xs text-muted-foreground">Valores por conta registrados no contexto; não representam saldos bancários confirmados.</p></div>
    </div>
    {visible.accountDetails.length===0?<p className="text-sm text-muted-foreground">Nenhuma conta registrada.</p>:<ul className="divide-y divide-[#e5edf7]">{visible.accountDetails.map(a=>
      <li className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm" key={a.id}>
        <span className="flex min-w-0 items-center gap-2 font-medium text-[#2c4462]">
          {a.type==='cartao'?<CreditCard className="h-4 w-4 shrink-0 text-[#7152bc]"/>:<Landmark className="h-4 w-4 shrink-0 text-[#1a73e8]"/>}
          <span className="break-words">{a.name} ({a.type})</span>
        </span>
        <span className="font-semibold tabular-nums text-[#233953]">{money.format(a.balance)}</span>
        {(a.type==='banco'||a.type==='caixa')&&<PersonalOpeningEdit key={selected+':'+a.id} contextId={selected} accountId={a.id} accountName={a.name} refreshing={loading} onChanged={()=>setPositionRevision(v=>v+1)}/>}
      </li>)}</ul>}
   </div>
  </section>}
  {visible&&!error&&result?.contextId===selected&&section==='analysis'&&<section className="mt-4 space-y-4"><PersonalPeriodFlow key={'analysis-flow:'+selected} contextId={selected} revision={positionRevision} showChart/><PersonalCashProjection key={'projection:'+selected} reports={result.projection}/></section>}
  {visible&&!error&&(section==='pagar'||section==='receber')&&<PersonalObligations key={'obligations:'+selected+':'+section} contextId={selected} type={section} accounts={visible.accountDetails} refreshing={loading} onChanged={()=>setPositionRevision(v=>v+1)}/>}
  {visible&&!error&&(!contextId||section==='bank-import')&&<PersonalBankImport key={'bank-import:'+selected} contextId={selected} accounts={visible.accountDetails} refreshing={loading} onReconciled={r=>{setImportNotice('Conciliação confirmada: '+(r.replayed?'recibo existente':r.mode==='movement'?'evidência vinculada sem nova baixa':'baixa de obrigação existente')+'. Saldo registrado: '+money.format(r.balance/100)+'.');setPositionRevision(v=>v+1);}} onImported={r=>{setImportNotice('Recibo confirmado: '+r.newCount+' novos fatos. Saldo registrado: '+money.format(r.balance/100)+'.');setPositionRevision(v=>v+1);}}/>}
  {visible&&!error&&(!contextId||section==='card-import')&&<PersonalCardImport key={'card-import:'+selected} contextId={selected} accounts={visible.accountDetails} refreshing={loading} onImported={n=>{setImportNotice('Recibo confirmado: '+n+' compras novas de cartão. Caixa preservado.');setPositionRevision(v=>v+1);}}/>}
  {visible&&!error&&(!contextId||section==='transfers')&&<PersonalTransferReview key={'transfer-review:'+selected} contextId={selected} accounts={visible.accountDetails} refreshing={loading} onDone={id=>{setImportNotice('Transferência confirmada: '+id);setPositionRevision(v=>v+1);}}/>}
  {visible&&!error&&(!contextId||section==='history')&&<PersonalCompositeHistory key={'composite-history:'+selected} contextId={selected} accounts={visible.accountDetails} refreshing={loading} revision={positionRevision} onDone={id=>{setImportNotice('Reversão confirmada: '+id);setPositionRevision(v=>v+1);}}/>}
  {selectedAuthorized&&(!contextId||section==='catalog')&&<PersonalCatalogForm key={'catalog:'+selected} contextId={selected} onChanged={()=>setPositionRevision(v=>v+1)}/>}
  {!contextId&&<button type="button" className="mt-4 text-sm font-medium underline underline-offset-4" onClick={()=>{setResult(null);setSelected('');setContexts(null);setRevision(v=>v+1);}}>Atualizar contextos</button>}
 </article>;
}
