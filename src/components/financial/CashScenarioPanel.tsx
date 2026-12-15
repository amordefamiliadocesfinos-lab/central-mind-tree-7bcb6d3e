import {useMemo,useRef,useState} from 'react';
import {CartesianGrid,Legend,Line,LineChart,ReferenceLine,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import {Button} from '@/components/ui/button';
import {formatCurrency} from '@/lib/utils';
import {projectCash,type ProjectionEntry} from '@/lib/financial/cashProjection';
import {scenarioEntries,type ScenarioEvent,type ReceiptRecovery} from '@/lib/financial/cashScenario';
import {cashDecision} from '@/lib/financial/cashDecision';
import type {PositionAccount} from '@/lib/financial/strategicPosition';

const money=(v:number)=>formatCurrency(v);
const date=(v:string)=>v.split('-').reverse().join('/');
type Props={accounts:PositionAccount[];entries:ProjectionEntry[];today:string;horizon:30|60|90;base:ReturnType<typeof projectCash>};

export function CashScenarioPanel({accounts,entries,today,horizon,base}:Props){
 const [delay,setDelay]=useState(0);
 const [events,setEvents]=useState<ScenarioEvent[]>([]);
 const [recoveries,setRecoveries]=useState<ReceiptRecovery[]>([]);
 const [receiptId,setReceiptId]=useState('');
 const [receiptDate,setReceiptDate]=useState(today);
 const [reserve,setReserve]=useState('');
 const [type,setType]=useState<'receber'|'pagar'>('pagar');
 const [description,setDescription]=useState('');
 const [amount,setAmount]=useState('');
 const [eventDate,setEventDate]=useState(today);
 const [error,setError]=useState('');
 const nextId=useRef(1);
 const calculated=useMemo(()=>{
   try{return {result:projectCash(accounts,scenarioEntries(entries,today,{receiptDelay:delay,events,recoveries}),today,horizon),error:null};}
   catch(e){return {result:null,error:e instanceof Error?e.message:'Cenário indisponível.'};}
 },[accounts,entries,today,horizon,delay,events,recoveries]);
 const simulated=calculated.result;
 const receiptChoices=base.overdueReceiptEvents.filter(e=>!recoveries.some(r=>r.entryId===e.id));
 const reserveComparison=useMemo(()=>{try{return {base:cashDecision(base,reserve).capacity,scenario:simulated?cashDecision(simulated,reserve).capacity:null,error:''};}catch(e){return {base:null,scenario:null,error:e instanceof Error?e.message:'Reserva indisponível.'};}},[base,simulated,reserve]);
 const chart=base.days.map((day,i)=>({date:day.date,base:day.balance,scenario:simulated?.days[i]?.balance??null}));
 function addEvent(){
   const event:ScenarioEvent={id:String(nextId.current),type,description,amount:amount.trim().replace(',','.'),date:eventDate};
   try{scenarioEntries(entries,today,{receiptDelay:delay,events:[...events,event],recoveries});nextId.current++;setEvents([...events,event]);setDescription('');setAmount('');setError('');}
   catch(e){setError(e instanceof Error?e.message:'Evento inválido.');}
 }
 function addRecovery(){
   if(!receiptChoices.some(e=>e.id===receiptId)){setError('Selecione um recebível vencido disponível.');return;}
   const next=[...recoveries,{entryId:receiptId,date:receiptDate}];
   try{scenarioEntries(entries,today,{receiptDelay:delay,events,recoveries:next});setRecoveries(next);setReceiptId('');setError('');}catch(e){setError(e instanceof Error?e.message:'Recuperação inválida.');}
 }
 function reset(){setDelay(0);setEvents([]);setRecoveries([]);setReceiptId('');setReceiptDate(today);setReserve('');setType('pagar');setDescription('');setAmount('');setEventDate(today);setError('');}
 return <details className="rounded-lg border p-3 space-y-3">
  <summary className="font-semibold cursor-pointer">Simular cenários de caixa — E6.7</summary>
  <p className="text-xs text-muted-foreground">Hipóteses temporárias, sem gravar ou alterar obrigações, pagamentos ou saldo. A base é a projeção por vencimento do painel; vendas, compras, financiamento e outras entradas/saídas adicionais devem ser informadas como valores líquidos de caixa e nas respectivas datas. Não é previsão de receita ou lucro. Não repita compromissos já registrados.</p>
  <div className="flex flex-wrap items-end gap-2">
   <label className="text-sm flex flex-col gap-1">Atraso dos recebimentos ainda não vencidos (dias)
    <select className="h-9 rounded border bg-background px-2" value={delay} onChange={e=>setDelay(Number(e.target.value))}>{[0,7,15,30,60,90].map(d=><option key={d} value={d}>{d} dias</option>)}</select>
   </label>
   <Button variant="outline" size="sm" onClick={reset}>Limpar cenário</Button>
  </div>
  <p className="text-xs text-muted-foreground">O atraso altera apenas a data simulada dos recebimentos registrados a vencer. Os recebíveis vencidos continuam fora da base. Para simular recuperação de um recebível existente, use a seleção abaixo, sem duplicá-lo como entrada adicional. Financiamento exige também as saídas hipotéticas de pagamento correspondentes, se aplicáveis.</p>
  <div className="rounded border p-3 space-y-2">
   <h4 className="font-medium">Recuperação hipotética de recebíveis vencidos</h4>
   <p className="text-xs text-muted-foreground">Simula o recebimento integral do saldo aberto de uma obrigação existente na data escolhida. Não confirma cobrança, quitação ou recuperabilidade, não altera o vencimento real e não duplica o valor na projeção. Não repita esse valor nas hipóteses avulsas.</p>
   <div className="grid grid-cols-1 sm:grid-cols-2 gap-2"><label className="text-sm flex flex-col gap-1">Recebível existente<select className="h-9 rounded border bg-background px-2 w-full" value={receiptId} onChange={e=>setReceiptId(e.target.value)}><option value="">Selecione</option>{receiptChoices.map(e=><option key={e.id} value={e.id}>{e.description||e.id} · {date(e.originalDue)} · {money(e.amount)} · {e.id.slice(0,8)}</option>)}</select></label><label className="text-sm flex flex-col gap-1">Data hipotética de recuperação<input type="date" className="h-9 rounded border bg-background px-2" min={today} value={receiptDate} onChange={e=>setReceiptDate(e.target.value)}/></label></div>
   <Button size="sm" variant="outline" disabled={!receiptId} onClick={addRecovery}>Simular recuperação</Button>
   {!receiptChoices.length&&!recoveries.length&&<p className="text-xs">Nenhum recebível vencido disponível na leitura.</p>}
   {recoveries.map(r=>{const entry=base.overdueReceiptEvents.find(e=>e.id===r.entryId);return <div key={r.entryId} className="flex flex-wrap gap-2 justify-between items-center border-t pt-2 text-sm"><div>{entry?.description||r.entryId} · {entry?money(entry.amount):'Saldo não disponível'} · {date(r.date)}{r.date>base.end?' (fora do horizonte)':''}<p className="text-xs break-all">Obrigação: {r.entryId}</p></div><Button size="sm" variant="ghost" onClick={()=>{setRecoveries(prev=>prev.filter(x=>x.entryId!==r.entryId));setError('');}}>Remover</Button></div>;})}
  </div>
  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 items-end">
   <label className="text-sm flex flex-col gap-1">Tipo de hipótese<select className="h-9 rounded border bg-background px-2" value={type} onChange={e=>setType(e.target.value==='receber'?'receber':'pagar')}><option value="pagar">Saída</option><option value="receber">Entrada</option></select></label>
   <label className="text-sm flex flex-col gap-1">Descrição<input className="h-9 rounded border bg-background px-2" value={description} onChange={e=>setDescription(e.target.value)} placeholder="Ex.: máquina, venda, insumo" maxLength={120}/></label>
   <label className="text-sm flex flex-col gap-1">Valor (R$)<input className="h-9 rounded border bg-background px-2" inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0,00"/></label>
   <label className="text-sm flex flex-col gap-1">Data hipotética<input type="date" className="h-9 rounded border bg-background px-2" min={today} value={eventDate} onChange={e=>setEventDate(e.target.value)}/></label>
  </div>
  <Button size="sm" onClick={addEvent}>Adicionar hipótese</Button>
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  {events.length>0&&<div className="space-y-1 max-h-56 overflow-auto">{events.map(e=><div key={e.id} className="rounded border p-2 flex justify-between items-center gap-2 text-sm"><div>{e.type==='pagar'?'Saída':'Entrada'} · {e.description} · {money(Number(e.amount))} · {date(e.date)}{e.date>base.end?' (fora do horizonte)':''}</div><Button size="sm" variant="ghost" onClick={()=>{setEvents(events.filter(x=>x.id!==e.id));setError('');}} aria-label={'Remover '+e.description}>Remover</Button></div>)}</div>}
  {calculated.error&&<p role="alert" className="text-sm text-destructive">{calculated.error}</p>}
  {simulated&&<>
   <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr className="border-b"><th className="p-2">Indicador</th><th className="p-2">Base</th><th className="p-2">Cenário</th></tr></thead><tbody>{[{label:'Entradas no horizonte',a:base.incoming,b:simulated.incoming},{label:'Saídas no horizonte',a:base.outgoing,b:simulated.outgoing},{label:'Saldo final',a:base.closing,b:simulated.closing},{label:'Menor saldo diário',a:base.minimum,b:simulated.minimum},{label:'Cobertura adicional estimada',a:base.peakFundingGap,b:simulated.peakFundingGap}].map(x=><tr key={x.label} className="border-b"><td className="p-2">{x.label}</td><td className="p-2">{money(x.a)}</td><td className={'p-2 '+(x.b<0?'text-destructive':'')}>{money(x.b)}</td></tr>)}</tbody></table></div>
   <p className="text-sm">Variação do saldo final: <strong>{money(simulated.closing-base.closing)}</strong> · Primeiro déficit simulado: <strong>{simulated.firstShortfall?date(simulated.firstShortfall):'Nenhum no horizonte'}</strong></p>
   <div className="rounded border p-3 space-y-2">
    <h4 className="font-medium">Reserva mínima e capacidade de desembolso — comparação</h4>
    <p className="text-xs text-muted-foreground">A mesma reserva informada pelo gestor é aplicada à base e ao cenário. Limite estimado para desembolso imediato, não aprovação de investimento. Não inclui retorno econômico, custo de capital ou obrigações não registradas.</p>
    <label className="text-sm flex flex-col gap-1 max-w-xs">Reserva para esta simulação (R$)<input className="h-9 rounded border bg-background px-2" inputMode="decimal" value={reserve} onChange={e=>setReserve(e.target.value)} placeholder="Informe a reserva"/></label>
    {reserveComparison.error&&<p role="alert" className="text-sm text-destructive">{reserveComparison.error}</p>}
    {reserveComparison.base&&reserveComparison.scenario&&<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th className="text-left p-1">Indicador</th><th className="p-1">Base</th><th className="p-1">Cenário</th></tr></thead><tbody>{([{key:'available',label:'Limite de saída imediata'},{key:'reserveGap',label:'Insuficiência da reserva'}] as const).map(x=><tr key={x.key} className="border-t"><td className="p-1">{x.label}</td><td className="p-1 text-center">{money(reserveComparison.base![x.key])}</td><td className="p-1 text-center">{money(reserveComparison.scenario![x.key])}</td></tr>)}<tr className="border-t"><td className="p-1">Primeira insuficiência</td><td className="p-1 text-center">{reserveComparison.base.firstBreach?date(reserveComparison.base.firstBreach):'Nenhuma no horizonte'}</td><td className="p-1 text-center">{reserveComparison.scenario.firstBreach?date(reserveComparison.scenario.firstBreach):'Nenhuma no horizonte'}</td></tr></tbody></table></div>}
   </div>
   <div className="h-56"><ResponsiveContainer width="100%" height="100%"><LineChart data={chart}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="date" tickFormatter={v=>date(v).slice(0,5)} minTickGap={25}/><YAxis tickFormatter={v=>formatCurrency(v,{compact:true})}/><Tooltip labelFormatter={v=>date(String(v))} formatter={(v:number)=>money(v)}/><Legend/><ReferenceLine y={0} stroke="#ef4444" strokeDasharray="4 4"/><Line type="linear" dataKey="base" name="Base registrada" stroke="#64748b" dot={false}/><Line type="linear" dataKey="scenario" name="Cenário hipotético" stroke="#2563eb" dot={false}/></LineChart></ResponsiveContainer></div>
   <p className="text-xs text-muted-foreground">Após o horizonte: entradas {money(simulated.beyondIncoming)} · saídas {money(simulated.beyondOutgoing)}. Cobertura adicional não é recomendação de crédito nem capacidade de investimento validada.</p>
  </>}
 </details>;
}
