import {useMemo,useState} from 'react';
import {Link} from 'react-router-dom';
import {financialOriginLinks} from '@/lib/financial/originLinks';
import {CashScenarioPanel} from './CashScenarioPanel';
import {CashDecisionPanel} from './CashDecisionPanel';
import {CartesianGrid,Line,LineChart,ReferenceLine,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import {Button} from '@/components/ui/button';
import {formatCurrency} from '@/lib/utils';
import {projectCashResilience,type ProjectionEntry} from '@/lib/financial/cashProjection';
import type {PositionAccount} from '@/lib/financial/strategicPosition';
const money=(v:number)=>formatCurrency(v);
const date=(v:string)=>v.split('-').reverse().join('/');
const chartMoney = new Intl.NumberFormat('pt-BR', {
 style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1,
});
export function CashProjectionPanel({accounts,entries,today}:{accounts:PositionAccount[];entries:ProjectionEntry[];today:string}){
 const [horizon,setHorizon]=useState<30|60|90>(30);
 const result=useMemo(()=>{try{return {reports:projectCashResilience(accounts,entries,today),error:null};}catch(e){return {reports:null,error:e instanceof Error?e.message:'Projeção indisponível.'};}},[accounts,entries,today]);
 const selected=result.reports?.find(r=>r.horizon===horizon);
 const p=selected?.base;
 const entriesById=useMemo(()=>new Map(entries.map(e=>[e.id,e])),[entries]);
 const originLinks=(id:string)=>{
  const entry=entriesById.get(id);
  const links=entry?financialOriginLinks(entry):[];
  return links.length?<div className="flex flex-wrap gap-1 py-1">{links.map(link=><Button key={link.to} size="sm" variant="outline" asChild><Link to={link.to}>{link.label}</Link></Button>)}</div>:<p className="text-xs text-muted-foreground">Sem origem vinculada disponível.</p>;
 };
 return <section className="border-t pt-3 space-y-3">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Fluxo de caixa futuro e agenda financeira</h3><div className="flex gap-1">{([30,60,90] as const).map(n=><Button key={n} size="sm" variant={horizon===n?'default':'outline'} onClick={()=>setHorizon(n)} aria-pressed={horizon===n}>{n} dias</Button>)}</div></div>
  <p className="text-xs text-muted-foreground">A projeção usa os vencimentos já registrados. Pagamentos em atraso entram hoje. Recebíveis vencidos ficam separados. As demais entradas dependem do pagamento na data prevista.</p>
  {result.error&&<p role="alert" className="text-sm text-destructive">{result.error}</p>}
  {p&&p.cashAccountCount===0&&<p role="alert">Não há caixa ou banco ativo visível: disponibilidade inicial não comprovada. Confira as contas antes de projetar.</p>}
  {p&&p.cashAccountCount>0&&<>
   <p className="text-xs text-muted-foreground">{date(p.today)} a {date(p.end)} · saldo inicial registrado, sujeito à conferência no extrato. Cartões ficam fora do caixa.</p>
   <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">{[{label:'Caixa inicial registrado',v:p.opening},{label:'Entradas previstas',v:p.incoming},{label:'Saídas previstas',v:p.outgoing},{label:'Caixa final projetado',v:p.closing},{label:'Menor saldo projetado',v:p.minimum},{label:'Cobertura adicional estimada',v:p.peakFundingGap}].map(x=><div key={x.label} className="rounded border p-2"><p className="text-xs text-muted-foreground">{x.label}</p><strong className={x.v<0?'text-destructive':''}>{money(x.v)}</strong></div>)}</div>
   <p className="text-sm">{p.firstShortfall?'Primeiro déficit projetado: '+date(p.firstShortfall):'Nenhum déficit no cenário registrado deste horizonte.'}</p>
   <p className="text-xs text-muted-foreground">A cobertura adicional estima quanto faltaria no menor saldo entre a abertura e os fechamentos diários.</p>
   <div className="h-56"><ResponsiveContainer width="100%" height="100%"><LineChart data={p.days}><CartesianGrid strokeDasharray="3 3"/><XAxis tick={{fontSize:11}} dataKey="date" tickFormatter={v=>date(v).slice(0,5)} minTickGap={25}/><YAxis width={84} tick={{fontSize:11}} tickFormatter={v=>chartMoney.format(v)}/><Tooltip labelFormatter={v=>date(String(v))} formatter={(v:number)=>money(v)}/><ReferenceLine y={0} stroke="#ef4444" strokeDasharray="4 4"/><Line type="linear" dataKey="balance" name="Saldo projetado" stroke="#2563eb" dot={false}/></LineChart></ResponsiveContainer></div>
   <div className="rounded border p-2 text-sm space-y-1"><p>Pagamentos vencidos incluídos hoje: <strong>{money(p.overduePayables)}</strong></p><details><summary>Recebíveis vencidos não projetados: {money(p.overdueReceivables)} ({p.overdueReceiptCount})</summary><div className="max-h-56 overflow-auto">{p.overdueReceiptEvents.map(e=><div key={e.id} className="border-t py-1"><p>{date(e.originalDue)} · {e.description||'Obrigação registrada'} · {money(e.amount)}</p><p className="text-xs break-all text-muted-foreground">{e.id}</p>{originLinks(e.id)}</div>)}</div></details><p>Após o horizonte: a receber {money(p.beyondIncoming)} · a pagar {money(p.beyondOutgoing)}</p></div>
   <details className="space-y-3 rounded-xl border p-3">
    <summary className="cursor-pointer text-sm font-semibold">Capital de giro, cenários e decisões</summary>
   <section className="rounded border p-3 space-y-2">
    <h4 className="font-medium">Capital de giro — resistência de caixa</h4>
    <p className="text-xs text-muted-foreground">Compara os três horizontes na mesma leitura. Cenário conservador: nenhuma entrada prevista é recebida; todos os pagamentos registrados até o horizonte permanecem exigíveis. Não é previsão de inadimplência, NCG contábil ou garantia de liquidez. Não inclui novos compromissos.</p>
    <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr>{['Horizonte','Menor saldo base','Menor saldo sem entradas','Cobertura adicional sem entradas'].map(h=><th key={h} className="p-1">{h}</th>)}</tr></thead><tbody>{result.reports?.map(r=><tr key={r.horizon} className="border-t"><td className="p-1">{r.horizon} dias</td><td className="p-1">{money(r.base.minimum)}</td><td className="p-1">{money(r.stress.minimum)}</td><td className="p-1">{money(r.stress.peakFundingGap)}</td></tr>)}</tbody></table></div>
    <p className="text-sm">No horizonte selecionado, entradas excluídas na hipótese: <strong>{money(p.incoming)}</strong>. Recebíveis vencidos já estão fora da base.</p>
   </section>
   <section className="rounded border p-3 space-y-2"><h4 className="font-medium">Qualidade da agenda — vínculo de conta</h4><p className="text-xs text-muted-foreground">Obrigações projetadas no horizonte, inclusive pagamentos vencidos. A conta vinculada é referência cadastral, não confirmação de caixa ou conta de liquidação. Nenhuma obrigação é excluída pela ausência do vínculo.</p><div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr>{['Direção','Vínculo','Obrigações','Valor'].map(h=><th key={h} className="p-1">{h}</th>)}</tr></thead><tbody>{p.accountCoverage.map(g=><tr key={g.direction+g.kind} className="border-t"><td className="p-1">{g.direction==='pagar'?'Saída':'Entrada'}</td><td className="p-1">{({unassigned:'Sem conta vinculada',unavailable:'Conta não ativa/visível',card:'Cartão',cash:'Caixa/banco'})[g.kind]}</td><td className="p-1">{g.count}</td><td className="p-1">{money(g.value)}</td></tr>)}</tbody></table></div>{!p.accountCoverage.length&&<p className="text-xs">Nenhuma obrigação projetada no recorte.</p>}{p.accountCoverage.some(g=>g.kind==='unassigned'||g.kind==='unavailable')&&<p className="text-xs">Confira a origem e a conta de pagamento/recebimento na agenda antes de decidir sobre novos compromissos.</p>}</section>
   <CashDecisionPanel report={p} stress={selected?.stress}/>
   <CashScenarioPanel accounts={accounts} entries={entries} today={today} horizon={horizon} base={p}/>
   </details>
   <details className="rounded-xl border p-3"><summary className="cursor-pointer text-sm font-semibold">Agenda por vencimento</summary>
   <div className="max-h-80 overflow-auto space-y-1">{p.days.filter(d=>d.events.length).map(d=><details key={d.date} className="rounded border p-2 text-sm"><summary>{date(d.date)} · Entradas {money(d.incoming)} · Saídas {money(d.outgoing)} · Saldo {money(d.balance)}</summary>{d.events.map(e=><div key={e.id} className="border-t py-1"><p>{e.type==='pagar'?'Pagar':'Receber'} · {e.description||'Obrigação registrada'} · {money(e.amount)}</p><p className="text-xs break-all text-muted-foreground">Vencimento em {date(e.originalDue)}{!e.id.startsWith('saldo-fatura-') && ' · ' + e.id}</p>{originLinks(e.id)}</div>)}</details>)}{!p.days.some(d=>d.events.length)&&<p className="text-sm text-muted-foreground">Nenhum compromisso registrado no horizonte selecionado.</p>}</div></details>
  </>}
 </section>;
}
