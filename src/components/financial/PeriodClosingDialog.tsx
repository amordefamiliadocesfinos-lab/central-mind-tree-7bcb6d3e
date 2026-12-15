import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import { Link } from 'react-router-dom';
import { financialOriginLinks } from '@/lib/financial/originLinks';
import {CashPlanComparison} from './CashPlanComparison';
import {useEffect,useState} from 'react';
import {format,startOfMonth,endOfMonth,parseISO} from 'date-fns';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {supabase} from '@/integrations/supabase/client';
import {useRealizedCash} from '@/hooks/useRealizedCash';
import {formatCurrency} from '@/lib/utils';
import {reviewPeriodEntries,filterClosingFindings,closingIssueLabels,type ClosingIssue,type ClosingEntry} from '@/lib/financial/periodClosing';

// Local export of the current review queue. Neutralize spreadsheet formula prefixes in text.
function closingCsvCell(value:string|number|null|undefined, monetary=false){
 const raw=value==null?'':String(value);
 // Decimal strings read from the database must not pass through binary floating point.
 if(monetary&&/^-?\d+(?:\.\d+)?$/.test(raw))return '"'+raw.replace('.',',')+'"';
 const safe=typeof value==='string'&&(/^[\s]*[=+\-@]/.test(raw)||/^[\t\r\n]/.test(raw))?"'"+raw:raw;
 return '"'+safe.replace(/"/g,'""')+'"';
}
export function PeriodClosingDialog({open,onOpenChange}:{open:boolean;onOpenChange:(v:boolean)=>void}){
 const [start,setStart]=useState(format(startOfMonth(new Date()),'yyyy-MM-dd'));
 const [end,setEnd]=useState(format(endOfMonth(new Date()),'yyyy-MM-dd'));
 const [period,setPeriod]=useState({start,end,revision:0});
 const [review,setReview]=useState<ReturnType<typeof reviewPeriodEntries>|null>(null);
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(true);
 const [issue,setIssue]=useState<ClosingIssue|'all'|'logistics'>('all');
 const [page,setPage]=useState(0);
 const findings=review?(issue==='logistics'?review.logistics:filterClosingFindings(review.findings,issue)):[];
 const pageSize=20;
 const exportFindings=()=>{
  if(!review||loading||error||!findings.length)return;
  const filter=issue==='all'?'Todas as pendências':issue==='logistics'?'Fretes FIN-F17':closingIssueLabels[issue];
  const header=['Período de','Período até','Filtro','Referência do lançamento','Descrição','Tipo','Vencimento','Valor registrado (R$)','Pago/recebido acumulado (R$)','Data de pagamento registrada','Marca de conciliação','Pendências','Pedido de venda','Pedido de compra','Fechamento de produção'];
  const rows=findings.map(({entry:e,issues})=>[period.start,period.end,filter,e.id,e.description??'',e.type==='pagar'?'A pagar':'A receber',e.due_date,String(e.value),String(e.value_paid),e.payment_date??'',e.is_conciliated?'Registrada':'Não registrada',issues.map(k=>closingIssueLabels[k]).join(' | '),e.order_id??'',e.purchase_order_id??'',e.production_origin?.closing_id??'']);
  const csv=[header,...rows].map((row,index)=>row.map((cell,column)=>closingCsvCell(cell,index>0&&(column===7||column===8))).join(';')).join('\r\n');
  const url=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8;'}));
  const a=document.createElement('a');a.href=url;a.download='financeiro-revisao-'+period.start+'-a-'+period.end+'.csv';
  document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 const cash=useRealizedCash({startDate:parseISO(period.start),endDate:parseISO(period.end)},period.revision);
 useEffect(()=>{
  const controller=new AbortController();
  setReview(null);setError('');setLoading(true);setIssue('all');setPage(0);
  async function read(){
   const rows:ClosingEntry[]=[];let countExpected:number|null=null;
   for(let offset=0;;offset+=500){
    const {data,error,count}=await scopeBusinessQuery(supabase.from('financial_entries').select('id,type,description,notes,value:value::text,value_paid:value_paid::text,value_supplier_credit:value_supplier_credit::text,value_historical_settlement:value_historical_settlement::text,due_date,category_id,is_conciliated,payment_date,order_id,purchase_order_id,contact_id,production_origin:production_closing_financial_entries!production_closing_financial_entries_financial_entry_id_fkey(closing_id)',{count:'exact'})).eq('lifecycle_status','active').gte('due_date',period.start).lte('due_date',period.end).order('id').range(offset,offset+499).abortSignal(controller.signal);
    if(error||count===null||!data||(countExpected!==null&&countExpected!==count))throw Error('Consulta de obrigações incompleta ou alterada.');
    countExpected=count;rows.push(...data as unknown as ClosingEntry[]);
    if(rows.length===count)break;
    if(data.length!==500||rows.length>count)throw Error('Consulta incompleta.');
   }
   if(!controller.signal.aborted)setReview(reviewPeriodEntries(rows,period.start,period.end));
  }
  read().catch(e=>{if(!controller.signal.aborted)setError(e.message||'Falha na consulta.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[period]);
 return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
 <DialogHeader><DialogTitle>Fechamento financeiro assistido</DialogTitle><DialogDescription>Consulta independente dos filtros do dashboard. Não encerra o período nem altera lançamentos.</DialogDescription></DialogHeader>
 <div className="grid grid-cols-2 gap-2"><div><Label>De</Label><Input type="date" value={start} onChange={e=>setStart(e.target.value)}/></div><div><Label>Até</Label><Input type="date" value={end} onChange={e=>setEnd(e.target.value)}/></div></div>
 <Button variant="outline" disabled={!start||!end||start>end||loading||cash.loading} onClick={()=>setPeriod({start,end,revision:period.revision+1})}>Consultar período</Button>
 <p className="text-xs text-muted-foreground">Período consultado: {period.start} a {period.end}. Obrigações pelo vencimento com saldo atual; caixa pela data do movimento. Não é posição histórica na data final.</p>
 {(loading||cash.loading)&&<p role="status">Consultando...</p>}
 {(error||cash.error)&&<p role="alert" className="text-destructive">{error||cash.error}</p>}
 {cash.report&&<div className="rounded border p-3 space-y-1"><strong>Caixa realizado — movimentos visíveis</strong><p>Entradas: {formatCurrency(cash.report.incoming)}</p><p>Saídas: {formatCurrency(cash.report.outgoing)}</p><p>Variação líquida: {formatCurrency(cash.report.net)}</p><p className="text-xs text-muted-foreground">Inclui transferências internas e não representa lucro.</p></div>}
 {open&&cash.report&&<CashPlanComparison key={period.start+':'+period.end} actual={cash.report} start={period.start} end={period.end}/>}
 {review&&<div className="rounded border p-3 space-y-1"><strong>Obrigações ativas com vencimento no período</strong><p>A pagar atualmente: {formatCurrency(review.payable)}</p><p>A receber atualmente: {formatCurrency(review.receivable)}</p><p>Sem categoria: {review.uncategorized}</p><p>Com pagamento e sem marca de conciliação: {review.unconfirmed}</p><p>Pago acima do valor: {review.overpaid}</p></div>}
 {review&&<section className="rounded border p-3 space-y-3" aria-label="Lançamentos para revisar">
 <h3 className="font-semibold">{issue==='logistics'?'Custos logísticos registrados':'Lançamentos para revisar'} ({issue==='logistics'?review.logistics.length:review.findings.length})</h3>
 <p className="text-xs text-muted-foreground">Obrigações ativas por vencimento. Cada lançamento aparece uma única vez, mesmo com vários motivos. A marca de conciliação é apenas um estado registrado; não prova crédito bancário.</p>
 <div className="flex flex-wrap gap-2" aria-label="Filtrar pendências">
 {(['all','uncategorized','unconfirmed','overpaid'] as const).map(key=><Button key={key} type="button" size="sm" variant={issue===key?'default':'outline'} aria-pressed={issue===key} onClick={()=>{setIssue(key);setPage(0);}}>{key==='all'?'Todas':closingIssueLabels[key]} ({key==='all'?review.findings.length:review[key]})</Button>)}
 <Button type="button" size="sm" variant={issue==='logistics'?'default':'outline'} aria-pressed={issue==='logistics'} onClick={()=>{setIssue('logistics');setPage(0);}}>Fretes FIN-F17 ({review.logistics.length})</Button>
 </div>
 {issue==='logistics'&&<p className="text-xs text-muted-foreground">Todos os lançamentos ativos identificados pelo marcador FIN-F17 no vencimento consultado, inclusive sem pendências de revisão. O valor pago é acumulado registrado, não prova independente do movimento bancário nem do custo econômico.</p>}
 <Button type="button" size="sm" variant="outline" disabled={!findings.length||loading||!!error} onClick={exportFindings}>Exportar lista filtrada (CSV) — {findings.length}</Button>
 <p className="text-xs text-muted-foreground">O arquivo contém todas as ocorrências do filtro, inclusive as demais páginas. É uma lista de revisão dos registros consultados, não um fechamento certificado.</p>
 {!findings.length&&<p className="text-sm text-muted-foreground">Nenhum lançamento neste recorte de revisão. Isso não certifica fechamento ou conciliação.</p>}
 {findings.slice(page*pageSize,(page+1)*pageSize).map(({entry,issues})=><div key={entry.id} className="rounded border p-3 space-y-2 text-sm">
 <strong className="break-words">{entry.description||'Lançamento sem descrição'}</strong>
 <p>{entry.type==='pagar'?'A pagar':'A receber'} · Vencimento: {entry.due_date.split('-').reverse().join('/')}</p>
 <p>Valor: {formatCurrency(Number(entry.value))} · Pago/recebido: {formatCurrency(Number(entry.value_paid))}{Number(entry.value_supplier_credit||0)>0&&<> · Crédito: {formatCurrency(Number(entry.value_supplier_credit))}</>}{Number(entry.value_historical_settlement||0)>0&&<> · Quitação histórica: {formatCurrency(Number(entry.value_historical_settlement))}</>}</p>
 <p>Data de pagamento registrada: {entry.payment_date?.split('-').reverse().join('/')||'Não informada'}</p>
 {issue==='logistics'&&<p className="text-xs">{entry.type==='pagar'&&entry.order_id?'Despesa com pedido vinculado':'Identidade incompleta ou incompatível — revisar origem'} · {entry.is_conciliated?'Com marca de conciliação':'Sem marca de conciliação'}</p>}
 <div className="flex flex-wrap gap-1">{issues.map(key=><span key={key} className="rounded border px-2 py-1 text-xs">{closingIssueLabels[key]}</span>)}</div>
 <p className="break-all text-xs text-muted-foreground">Referência: {entry.id}</p>
 <div className="flex flex-wrap gap-2">{financialOriginLinks(entry).map(link=><Button key={link.to} asChild size="sm" variant="outline"><Link to={link.to} onClick={()=>onOpenChange(false)}>{link.label}</Link></Button>)}</div>
 </div>)}
 {findings.length>pageSize&&<div className="flex justify-between items-center"><Button type="button" size="sm" variant="outline" disabled={page===0} onClick={()=>setPage(v=>v-1)}>Anterior</Button><span className="text-xs">{page+1} / {Math.ceil(findings.length/pageSize)}</span><Button type="button" size="sm" variant="outline" disabled={(page+1)*pageSize>=findings.length} onClick={()=>setPage(v=>v+1)}>Próxima</Button></div>}
 </section>}
 <div className="rounded border p-3 text-sm space-y-2"><strong>Conferências ainda necessárias</strong><p>Extratos bancários, transferências, repasses Shopee e diferenças de integridade monetária. A marca de conciliação não é prova independente de crédito bancário.</p><p>Fiscal e tributos: pendência independente, fora deste ciclo. Nenhum valor tributário presumido.</p><p>Leitura paginada não transacional; confirme alterações na origem. Este relatório não certifica fechamento.</p></div>
 <Button variant="outline" onClick={()=>onOpenChange(false)}>Fechar</Button>
 </DialogContent></Dialog>;
}
