import {useMemo,useState} from 'react';
import {formatCurrency} from '@/lib/utils';
import {cashDecision,cashRecommendations} from '@/lib/financial/cashDecision';
import type {projectCash} from '@/lib/financial/cashProjection';

const money=(v:number)=>formatCurrency(v);
const date=(v:string)=>v.split('-').reverse().join('/');
type Report=ReturnType<typeof projectCash>;

export function CashDecisionPanel({report,scenario=false,stress}:{report:Report;scenario?:boolean;stress?:Report}){
 const [reserve,setReserve]=useState('');
 const baseline=useMemo(()=>cashDecision(report,''),[report]);
 const calculation=useMemo(()=>{try{return {capacity:cashDecision(report,reserve).capacity,error:null};}catch(e){return {capacity:null,error:e instanceof Error?e.message:'Estimativa indisponível.'};}},[report,reserve]);
 const {alerts}=baseline;
 const cap=calculation.capacity;
 const conservative=useMemo(()=>{if(!stress||!reserve.trim())return null;try{return cashDecision(stress,reserve).capacity;}catch{return null;}},[stress,reserve]);
 const recommendations=useMemo(()=>cashRecommendations({alerts,capacity:cap}),[alerts,cap]);
 const risks=alerts.firstShortfall!==null||alerts.overduePayables>0||alerts.overdueReceivables>0||alerts.todayPayables>0||alerts.upcomingPayables>0||Boolean(cap?.firstBreach);
 return <section className="rounded-lg border p-3 space-y-3">
  <h3 className="font-semibold">Capacidade de investimento e alertas preventivos {scenario?'— cenário hipotético':'— base registrada'}</h3>
  <p className="text-xs text-muted-foreground">Estimativa de desembolso único imediato dentro do horizonte até {date(report.end)}, condicionada ao menor saldo diário (incluindo o inicial) e à reserva informada. Não representa caixa confirmado, limite aprovado de investimento, financiamento ou recomendação de compra. Não contempla obrigações não registradas, ordem intradiária nem retorno do investimento.</p>
  <label className="text-sm flex flex-col gap-1 max-w-xs">Reserva mínima de caixa definida pelo gestor (R$)
   <input className="h-9 rounded border bg-background px-2" value={reserve} onChange={e=>setReserve(e.target.value)} inputMode="decimal" placeholder="Informe a reserva"/>
  </label>
  {calculation.error&&<p role="alert" className="text-sm text-destructive">{calculation.error}</p>}
  {!cap&&!calculation.error&&<p className="text-sm text-muted-foreground">Sem reserva informada, a capacidade estimada não é calculada.</p>}
  {cap&&<>
   <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
    {[{label:'Reserva escolhida',value:cap.reserve},{label:'Limite estimado de saída imediata',value:cap.available},{label:'Insuficiência para manter a reserva',value:cap.reserveGap}].map(x=><div key={x.label} className="rounded border p-2"><p className="text-xs text-muted-foreground">{x.label}</p><strong>{money(x.value)}</strong></div>)}
   </div>
   {conservative&&<div className="rounded border p-2 text-sm space-y-1"><strong>Cenário sem entradas previstas</strong><p>Limite estimado preservando a mesma reserva: {money(conservative.available)}</p><p>Insuficiência máxima para manter a reserva: {money(conservative.reserveGap)}</p>{conservative.firstBreach&&<p className="text-destructive">Primeira insuficiência da reserva: {date(conservative.firstBreach)}. Reavalie desembolsos antes de assumir compromissos.</p>}<p className="text-xs text-muted-foreground">Hipótese conservadora, não autorização de investimento. Ativos imobilizados não foram avaliados nem tratados como disponibilidade.</p></div>}
   <p className="text-xs text-muted-foreground">Limite = máximo entre zero e (menor saldo − reserva), sem arredondar disponibilidade para cima. Use a simulação para testar data, parcelas e outras hipóteses.</p>
  </>}
  <h4 className="font-medium">Pontos de atenção</h4>
  <div className="space-y-1 text-sm" aria-live="polite">
   {alerts.firstShortfall&&<p className="rounded border p-2 text-destructive">Déficit projetado em {date(alerts.firstShortfall)}. Maior insuficiência: {money(alerts.peakFundingGap)}.</p>}
   {cap?.firstBreach&&<p className="rounded border p-2 text-destructive">Reserva abaixo do mínimo escolhido em {date(cap.firstBreach)}. Insuficiência máxima: {money(cap.reserveGap)}.</p>}
   {alerts.overduePayables>0&&<p className="rounded border p-2">Obrigações vencidas a pagar: {money(alerts.overduePayables)}. Incluídas hoje na projeção.</p>}
   {alerts.overdueReceivables>0&&<p className="rounded border p-2">Recebíveis vencidos: {alerts.overdueReceiptCount} obrigações, {money(alerts.overdueReceivables)}. Fora das entradas presumidas.</p>}
   {alerts.todayPayables>0&&<p className="rounded border p-2">Vencem hoje: {money(alerts.todayPayables)}, além dos vencidos.</p>}
   {alerts.upcomingPayables>0&&<p className="rounded border p-2">Próximos 7 dias (a partir de amanhã): {alerts.upcomingCount} compromissos, {money(alerts.upcomingPayables)}. Consulte a agenda.</p>}
   {!risks&&<p className="text-muted-foreground">Nenhum desses alertas foi acionado no recorte registrado. Isso não comprova ausência de risco financeiro.</p>}
  </div>
  <h4 className="font-medium">Recomendações gerenciais — E6.10</h4>
  <p className="text-xs text-muted-foreground">Orientações consultivas priorizadas por regras reproduzíveis, derivadas da mesma leitura até {date(report.end)}. A decisão e a execução permanecem com o gestor.</p>
  <div className="space-y-2" aria-live="polite">
   {recommendations.map(r=><article key={r.id} className="rounded border p-2 space-y-1 text-sm"><div className="flex items-start gap-2"><span className={'font-semibold capitalize '+(r.priority==='urgente'?'text-destructive':'')}>{r.priority}</span><span>{r.action}</span></div><p className="text-xs"><strong>Evidência:</strong> {r.evidence.label}{r.evidence.amount!==undefined?' · '+money(r.evidence.amount):''}{r.evidence.date?' · '+date(r.evidence.date):''}{r.evidence.count!==undefined?' · '+r.evidence.count+' registros':''}</p><p className="text-xs text-muted-foreground">Fonte: {r.source}. {r.uncertainty}</p></article>)}
   {!recommendations.length&&<p className="text-sm text-muted-foreground">Nenhuma orientação adicional foi acionada pelas regras neste recorte. Continue conferindo os registros e as premissas antes de decidir.</p>}
  </div>
 </section>;
}
