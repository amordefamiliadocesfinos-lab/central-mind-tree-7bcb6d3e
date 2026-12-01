import {useEffect,useState} from 'react';
import {PatrimonialStockEvidence} from './PatrimonialStockEvidence';
import {CashProjectionPanel} from './CashProjectionPanel';
import type {ProjectionEntry} from '@/lib/financial/cashProjection';
import {format} from 'date-fns';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {formatCurrency} from '@/lib/utils';
import {strategicPosition,type PositionAccount} from '@/lib/financial/strategicPosition';
export function StrategicPositionPanel({refreshToken}:{refreshToken:unknown}){
 const [revision,setRevision]=useState(0);
 const [report,setReport]=useState<ReturnType<typeof strategicPosition>|null>(null);
 const [projectionSource,setProjectionSource]=useState<{accounts:PositionAccount[];entries:ProjectionEntry[];today:string}|null>(null);
 const [error,setError]=useState('');
 const [checked,setChecked]=useState('');
 const [loading,setLoading]=useState(true);
 const [view,setView]=useState<'pagar'|'receber'>('pagar');
 useEffect(()=>{
  const controller=new AbortController();setReport(null);setProjectionSource(null);setError('');setLoading(true);
  async function read<T>(table:string,columns:string,filter:string,value:string):Promise<T[]>{
   const rows:T[]=[];let expected:number|null=null;
   for(let offset=0;;offset+=500){
    const {data,error,count}=await (supabase.from as any)(table).select(columns,{count:'exact'}).eq(filter,value).order('id').range(offset,offset+499).abortSignal(controller.signal);
    if(error||!data||count===null||(expected!==null&&expected!==count))throw Error('Leitura incompleta ou alterada.');
    expected=count;rows.push(...data);
    if(rows.length===count)return rows;
    if(data.length!==500||rows.length>count)throw Error('Leitura incompleta.');
   }
  }
  Promise.all([read<PositionAccount>('financial_accounts','id,name,type,current_balance:current_balance::text,is_active','is_active','true'),read<ProjectionEntry>('financial_entries','id,type,value:value::text,value_paid:value_paid::text,due_date,description,order_id,purchase_order_id,contact_id,production_origin:production_closing_financial_entries!production_closing_financial_entries_financial_entry_id_fkey(closing_id)','lifecycle_status','active')]).then(([a,e])=>{if(!controller.signal.aborted){const today=format(new Date(),'yyyy-MM-dd');setReport(strategicPosition(a,e,today));setProjectionSource({accounts:a,entries:e,today});setChecked(new Date().toLocaleString('pt-BR'));}}).catch(e=>{if(!controller.signal.aborted)setError(e.message||'Falha na consulta.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[revision,refreshToken]);
 return <section className="rounded-lg border p-3 space-y-3"><div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Posição financeira atual</h3><Button variant="outline" size="sm" disabled={loading} onClick={()=>setRevision(r=>r+1)}>Atualizar</Button></div>
 <p className="text-xs text-muted-foreground">Todas as contas e obrigações ativas visíveis, independente do período e filtros do painel. Saldos registrados, não confirmados por extrato.</p>
 {loading&&<p role="status">Consultando posição atual…</p>}{error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 {report&&<><div className="grid grid-cols-2 lg:grid-cols-4 gap-2">{[{label:'Caixas e bancos',value:report.cash},{label:'A receber — saldo aberto',value:report.receivable},{label:'A pagar — saldo aberto',value:report.payable},{label:'A pagar até hoje',value:report.duePayable},{label:'A receber até hoje',value:report.dueReceivable},{label:'Caixa após pagar vencidos e hoje',value:report.afterDue}].map(x=><div key={x.label} className="rounded border p-2"><p className="text-xs text-muted-foreground">{x.label}</p><strong>{!report.cashAccountCount&&['Caixas e bancos','Caixa após pagar vencidos e hoje'].includes(x.label)?'Indisponível':formatCurrency(x.value)}</strong></div>)}</div><p className="text-sm">Cobertura dos compromissos até hoje: {!report.cashAccountCount?'Disponibilidade não comprovada':report.coverage===null?'Sem compromissos exigíveis':report.coverage.toFixed(2)+'×'}</p><p className="text-xs text-muted-foreground">Saldo registrado em cartões (fora da disponibilidade): {formatCurrency(report.card)}. Cobertura gerencial, não índice contábil de liquidez. Consulta: {checked}. Não representa patrimônio nem lucro.</p></>}
 {report&&<section className="border-t pt-3 space-y-3">
 <h3 className="font-semibold">Composição dos saldos por conta</h3>
 <p className="text-xs text-muted-foreground">Fonte: contas ativas · saldo atual registrado. Cartões são separados de caixa e bancos, sem somar seus saldos às dívidas. Valores agregados na precisão de origem, arredondados para exibição.</p>
 {!report.cashAccountCount&&<p role="alert" className="text-sm text-destructive">Nenhuma conta de caixa ou banco visível. Não é possível afirmar disponibilidade de caixa.</p>}
 <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th className="text-left p-1">Conta</th><th className="text-left p-1">Tipo</th><th className="text-right p-1">Saldo registrado</th></tr></thead><tbody>{report.accountDetails.map(a=><tr key={a.id} className="border-t"><td className="p-1">{a.name}</td><td className="p-1">{a.type==='cartao'?'Cartão (fora do caixa)':a.type==='banco'?'Banco':'Caixa'}</td><td className="p-1 text-right tabular-nums">{formatCurrency(a.balance)}</td></tr>)}</tbody></table></div>
 <h3 className="font-semibold">Compromissos por vencimento</h3>
 <div className="flex gap-2">{(['pagar','receber'] as const).map(type=><Button key={type} size="sm" variant={view===type?'default':'outline'} aria-pressed={view===type} onClick={()=>setView(type)}>{type==='pagar'?'A pagar':'A receber'}</Button>)}</div>
 <p className="text-xs text-muted-foreground">Fonte: obrigações ativas, valor menos baixa acumulada legada; apenas saldo positivo, sem compensar excesso pago em outros registros. Vencimentos comparados à data da consulta. Não comprova recuperabilidade ou quitação bancária.</p>
 <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">{([{key:'overdue',label:'Vencidos'},{key:'today',label:'Hoje'},{key:'future',label:'Futuros'}] as const).map(x=><div key={x.key} className="rounded border p-2"><p className="text-xs text-muted-foreground">{x.label}</p><strong>{formatCurrency(report.aging[view][x.key].value)}</strong><p className="text-xs">{report.aging[view][x.key].count} obrigação(ões)</p></div>)}</div>
 </section>}
 {report&&<div className="border-t pt-3 space-y-3">
 <h3 className="font-semibold">Panorama patrimonial financeiro — FIN-F16</h3>
 <p className="text-xs text-muted-foreground">Posição parcial pelos registros ativos atuais. Não é balanço patrimonial ou patrimônio líquido contábil.</p>
 <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">{[{label:'Saldos positivos de caixas e bancos',value:report.positiveCash},{label:'Direitos a receber registrados',value:report.receivable},{label:'Recursos financeiros identificados',value:report.identifiedResources},{label:'Saldos negativos em caixas e bancos',value:report.negativeCash},{label:'Obrigações a pagar registradas',value:report.payable},{label:'Diferença financeira parcial',value:report.partialNet}].map(x=><div key={x.label} className="rounded border p-2"><p className="text-xs text-muted-foreground">{x.label}</p><strong>{!report.cashAccountCount&&['Saldos positivos de caixas e bancos','Recursos financeiros identificados','Saldos negativos em caixas e bancos','Diferença financeira parcial'].includes(x.label)?'Indisponível':formatCurrency(x.value)}</strong></div>)}</div>
 <p className="text-xs text-muted-foreground">Diferença = caixa líquido registrado + recebíveis em aberto − obrigações em aberto. Pode haver sobreposição entre saldo negativo bancário e obrigações; não representa patrimônio líquido. Cartões ficam separados para evitar dupla contagem. Recebíveis não comprovam recuperabilidade.</p>
 <div className="rounded border p-2 text-sm"><strong>Ativos não avaliados</strong><p>Estoques, máquinas, equipamentos, bens e investimentos: avaliação não confirmada. Não incluídos no cálculo, nem tratados como zero.</p></div>
 <PatrimonialStockEvidence refreshToken={revision}/>
 <h3 className="font-semibold">Central de decisões — posição atual</h3>
 <div className="rounded border p-2 text-sm"><p>{report.overduePayable>0?'Priorize a conferência das obrigações vencidas: '+formatCurrency(report.overduePayable):'Sem obrigações vencidas registradas na leitura.'}</p><p>{!report.cashAccountCount?'Disponibilidade de caixa não comprovada. Confira as contas.':report.afterDue<0?'A disponibilidade registrada não cobre os compromissos até hoje. Confira os extratos e vencimentos.':'A disponibilidade registrada cobre os compromissos até hoje; confirme os saldos antes de decidir.'}</p><p>{!report.cashAccountCount?'Saldos negativos não verificáveis sem contas de caixa ou banco.':report.negativeCash>0?'Há saldos negativos em caixas/bancos: '+formatCurrency(report.negativeCash):'Sem saldos negativos registrados em caixas/bancos.'}</p></div>
 <h3 className="font-semibold">Endividamento e comprometimento registrado</h3>
 <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">{[{label:'Vencidas antes de hoje',value:report.overduePayable},{label:'Vencem hoje',value:report.todayPayable},{label:'Vencimentos futuros',value:report.futurePayable}].map(x=><div key={x.label} className="rounded border p-2"><p className="text-xs text-muted-foreground">{x.label}</p><strong>{formatCurrency(x.value)}</strong></div>)}</div>
 <p className="text-sm">Obrigações abertas / recursos identificados: {!report.cashAccountCount||report.commitment===null?'Não calculável':(report.commitment*100).toFixed(1)+'%'}</p>
 <p className="text-xs text-muted-foreground">Indicador gerencial parcial, não índice de endividamento contábil. Financiamentos, juros futuros e passivos não registrados não estão comprovados nesta leitura. Consulte a origem das obrigações antes de decidir.</p>
 </div>}
 {projectionSource&&<CashProjectionPanel {...projectionSource}/>}
 </section>;
}
