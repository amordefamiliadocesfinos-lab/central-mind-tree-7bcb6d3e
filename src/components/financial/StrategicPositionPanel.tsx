import { readExistingCardInvoiceLinks } from '@/lib/financial/cardInvoiceSource';
import { positionObligations } from '@/lib/financial/positionObligations';
import {BUSINESS_FINANCIAL_CONTEXT_ID} from '@/lib/financial/businessContext';
import {useEffect,useState} from 'react';
import {PatrimonialStockEvidence} from './PatrimonialStockEvidence';
import {CashProjectionPanel} from './CashProjectionPanel';
import type {ProjectionEntry} from '@/lib/financial/cashProjection';
import {format} from 'date-fns';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {Link} from 'react-router-dom';
import {financialOriginLinks} from '@/lib/financial/originLinks';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {formatCurrency as sharedFormatCurrency} from '@/lib/utils';
import {strategicPosition,type PositionAccount} from '@/lib/financial/strategicPosition';
const formatCurrency=(value:number)=>sharedFormatCurrency(value,{maxDecimals:2});
export function StrategicPositionPanel({refreshToken}:{refreshToken:unknown}){
 const [revision,setRevision]=useState(0);
 const [report,setReport]=useState<ReturnType<typeof strategicPosition>|null>(null);
 const [projectionSource,setProjectionSource]=useState<{accounts:PositionAccount[];entries:ProjectionEntry[];today:string}|null>(null);
 const [error,setError]=useState('');
 const [checked,setChecked]=useState('');
 const [loading,setLoading]=useState(true);
 const [view,setView]=useState<'pagar'|'receber'>('pagar');
 const [bucket,setBucket]=useState<'all'|'overdue'|'today'|'future'>('all');
 const [accountFilter,setAccountFilter]=useState<string|null>(null);
 const [page,setPage]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();setReport(null);setProjectionSource(null);setError('');setLoading(true);setPage(0);setAccountFilter(null);
  function read<T extends {id:string}>(table:string,columns:string,filter:string,value:string):Promise<T[]>{
   return readFinancialPages<T>((from,to)=>(supabase.from as any)(table).select(columns,{count:'exact'}).eq('context_id',BUSINESS_FINANCIAL_CONTEXT_ID).eq(filter,value).order('id').range(from,to).abortSignal(controller.signal),controller.signal);
  }
  Promise.all([read<PositionAccount>('financial_accounts','id,name,type,current_balance:current_balance::text,is_active','is_active','true'),read<ProjectionEntry>('financial_entries','id,type,value:value::text,value_paid:value_paid::text,value_supplier_credit:value_supplier_credit::text,value_historical_settlement:value_historical_settlement::text,due_date,account_id,description,order_id,purchase_order_id,contact_id,production_origin:production_closing_financial_entries!production_closing_financial_entries_financial_entry_id_fkey(closing_id)','lifecycle_status','active'),
    readExistingCardInvoiceLinks(),
  ]).then(([a,entries,links])=>{
    if (controller.signal.aborted) return;
    const e = positionObligations(entries, links);
    const today=format(new Date(),'yyyy-MM-dd');setReport(strategicPosition(a,e,today));setProjectionSource({accounts:a,entries:e,today});setChecked(new Date().toLocaleString('pt-BR'));
  }).catch(e=>{if(!controller.signal.aborted)setError(e.message||'Falha na consulta.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[revision,refreshToken]);
 const details=(report?.openDetails??[]).filter(e=>e.type===view&&(bucket==='all'||e.bucket===bucket)&&(accountFilter===null||e.accountKey===accountFilter));
 const sources=new Map(projectionSource?.entries.map(e=>[e.id,e])??[]);
 const selectedAccount=report?.obligationGroups.find(g=>g.key===accountFilter);
 return <section className="min-w-0 rounded-xl border bg-card p-3 space-y-3 [overflow-wrap:anywhere]"><div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Posição financeira atual</h3><Button variant="outline" size="sm" disabled={loading} onClick={()=>setRevision(r=>r+1)}>Atualizar</Button></div>
 <p className="text-xs text-muted-foreground">Posição de hoje em todas as contas ativas, sem os filtros do período. Saldos registrados sujeitos à conferência no extrato.</p>
 {loading&&<p role="status">Consultando posição atual…</p>}{error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 {report&&<><div className="grid grid-cols-2 lg:grid-cols-3 gap-2">{[{label:'Caixas e bancos',value:report.cash},{label:'A receber — saldo aberto',value:report.receivable},{label:'A pagar — saldo aberto',value:report.payable},{label:'A pagar até hoje',value:report.duePayable},{label:'A receber até hoje',value:report.dueReceivable},{label:'Caixa após pagar vencidos e hoje',value:report.afterDue}].map(x=><div key={x.label} className="rounded border p-2"><p className="text-xs text-muted-foreground">{x.label}</p><strong>{!report.cashAccountCount&&['Caixas e bancos','Caixa após pagar vencidos e hoje'].includes(x.label)?'Indisponível':formatCurrency(x.value)}</strong></div>)}</div><p className="text-sm">Cobertura dos compromissos até hoje: {!report.cashAccountCount?'Disponibilidade não comprovada':report.coverage===null?'Sem compromissos exigíveis':report.coverage.toFixed(2)+'×'}</p><p className="text-xs text-muted-foreground">Saldo registrado em cartões (fora da disponibilidade): {formatCurrency(report.card)}. Cobertura gerencial, não índice contábil de liquidez. Consulta: {checked}. Não representa patrimônio nem lucro.</p></>}
 {projectionSource&&<CashProjectionPanel {...projectionSource}/>}
 {report&&<details className="border-t pt-3 space-y-3">
 <summary className="cursor-pointer text-sm font-semibold">Contas e compromissos por vencimento</summary>
 <h3 className="font-semibold">Composição dos saldos por conta</h3>
 <p className="text-xs text-muted-foreground">Fonte: contas ativas · saldo atual registrado. Cartões são separados de caixa e bancos, sem somar seus saldos às dívidas. Valores agregados na precisão de origem, arredondados para exibição.</p>
 {!report.cashAccountCount&&<p role="alert" className="text-sm text-destructive">Nenhuma conta de caixa ou banco visível. Não é possível afirmar disponibilidade de caixa.</p>}
 <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th className="text-left p-1">Conta</th><th className="text-left p-1">Tipo</th><th className="text-right p-1">Saldo registrado</th></tr></thead><tbody>{report.accountDetails.map(a=><tr key={a.id} className="border-t"><td className="p-1">{a.name}</td><td className="p-1">{a.type==='cartao'?'Cartão (fora do caixa)':a.type==='banco'?'Banco':'Caixa'}</td><td className="p-1 text-right tabular-nums">{formatCurrency(a.balance)}</td></tr>)}</tbody></table></div>
 <h3 className="font-semibold">Compromissos por vencimento</h3>
 <div className="flex gap-2">{(['pagar','receber'] as const).map(type=><Button key={type} size="sm" variant={view===type?'default':'outline'} aria-pressed={view===type} onClick={()=>{setView(type);setPage(0);}}>{type==='pagar'?'A pagar':'A receber'}</Button>)}</div>
 <p className="text-xs text-muted-foreground">Somente saldos em aberto. Nas faturas vinculadas, apenas o saldo restante passa para o vencimento seguinte.</p>
 <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">{([{key:'overdue',label:'Vencidos'},{key:'today',label:'Hoje'},{key:'future',label:'Futuros'}] as const).map(x=><button key={x.key} type="button" className={'rounded border p-2 text-left '+(bucket===x.key?'border-primary bg-muted':'')} aria-pressed={bucket===x.key} onClick={()=>{setBucket(bucket===x.key?'all':x.key);setPage(0);}}><p className="text-xs text-muted-foreground">{x.label}</p><strong>{formatCurrency(report.aging[view][x.key].value)}</strong><p className="text-xs">{report.aging[view][x.key].count} obrigação(ões) · conferir</p></button>)}</div>
 <h3 className="font-semibold">Obrigações abertas por conta vinculada</h3>
 <p className="text-xs text-muted-foreground">Conta da obrigação, não conta de pagamento confirmado. Obrigações de cartão aparecem no passivo registrado sem adicionar novamente o saldo do cartão. Contas ausentes/inativas ficam explícitas.</p>
 <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr>{['Conta vinculada','A pagar','A receber','A pagar até hoje','A receber até hoje'].map(h=><th key={h} className="p-1">{h}</th>)}</tr></thead><tbody>{report.obligationGroups.map(g=><tr key={g.key} className="border-t"><td className="p-1"><button type="button" className="text-left underline" aria-pressed={accountFilter===g.key} onClick={()=>{setAccountFilter(accountFilter===g.key?null:g.key);setPage(0);}}>{g.name}{g.kind==='cartao'?' (cartão)':''}</button><p className="text-xs text-muted-foreground">{g.count} obrigação(ões)</p></td><td className="p-1">{formatCurrency(g.payable)}</td><td className="p-1">{formatCurrency(g.receivable)}</td><td className="p-1">{formatCurrency(g.duePayable)}</td><td className="p-1">{formatCurrency(g.dueReceivable)}</td></tr>)}</tbody></table></div>
 <div className="rounded border p-2 space-y-2"><div className="flex flex-wrap justify-between gap-1"><strong className="text-sm">{view==='pagar'?'A pagar':'A receber'} · {details.length} obrigação(ões)</strong><Button variant="outline" size="sm" onClick={()=>{setBucket('all');setAccountFilter(null);setPage(0);}}>Limpar recorte</Button></div>
 <p className="text-xs text-muted-foreground">Recorte: {bucket==='all'?'Todos os vencimentos':bucket==='overdue'?'Vencidos':bucket==='today'?'Hoje':'Futuros'} · {selectedAccount?.name??'Todas as contas'}. O filtro detalha a composição sem alterar os totais do painel.</p>
 {!details.length&&<p className="text-sm">Nenhuma obrigação aberta neste recorte.</p>}
 {details.slice(page*15,(page+1)*15).map(e=>{const source=sources.get(e.id);return <div key={e.id} className="border-t py-2 text-sm space-y-1"><p className="flex flex-wrap justify-between gap-2"><strong>{source?.description||'Obrigação registrada'}</strong><strong>{formatCurrency(e.remaining)}</strong></p><p className="text-xs">Vencimento: {e.dueDate.split('-').reverse().join('/')} · saldo exato: R$ {e.exactRemaining}</p><p className="text-xs break-all text-muted-foreground">Obrigação: {e.id}</p><div className="flex flex-wrap gap-1">{source&&financialOriginLinks(source).map(l=><Button key={l.to} size="sm" variant="outline" asChild><Link to={l.to}>{l.label}</Link></Button>)}</div></div>;})}
 {details.length>15&&<div className="flex justify-between items-center"><Button size="sm" variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span className="text-xs">{page+1} / {Math.ceil(details.length/15)}</span><Button size="sm" variant="outline" disabled={(page+1)*15>=details.length} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>}</div>
 </details>}
 {report&&<details className="border-t pt-3 space-y-3">
 <summary className="cursor-pointer text-sm font-semibold">Patrimônio e endividamento</summary>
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
 </details>}
 </section>;
}
