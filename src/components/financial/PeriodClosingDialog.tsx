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
import {reviewPeriodEntries,type ClosingEntry} from '@/lib/financial/periodClosing';

export function PeriodClosingDialog({open,onOpenChange}:{open:boolean;onOpenChange:(v:boolean)=>void}){
 const [start,setStart]=useState(format(startOfMonth(new Date()),'yyyy-MM-dd'));
 const [end,setEnd]=useState(format(endOfMonth(new Date()),'yyyy-MM-dd'));
 const [period,setPeriod]=useState({start,end,revision:0});
 const [review,setReview]=useState<ReturnType<typeof reviewPeriodEntries>|null>(null);
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(true);
 const cash=useRealizedCash({startDate:parseISO(period.start),endDate:parseISO(period.end)},period.revision);
 useEffect(()=>{
  const controller=new AbortController();
  setReview(null);setError('');setLoading(true);
  async function read(){
   const rows:ClosingEntry[]=[];let countExpected:number|null=null;
   for(let offset=0;;offset+=500){
    const {data,error,count}=await supabase.from('financial_entries').select('id,type,value,value_paid,due_date,category_id,is_conciliated,payment_date',{count:'exact'}).eq('lifecycle_status','active').gte('due_date',period.start).lte('due_date',period.end).order('id').range(offset,offset+499).abortSignal(controller.signal);
    if(error||count===null||!data||(countExpected!==null&&countExpected!==count))throw Error('Consulta de obrigações incompleta ou alterada.');
    countExpected=count;rows.push(...data as ClosingEntry[]);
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
 <div className="rounded border p-3 text-sm space-y-2"><strong>Conferências ainda necessárias</strong><p>Extratos bancários, transferências, repasses Shopee e diferenças de integridade monetária. A marca de conciliação não é prova independente de crédito bancário.</p><p>Fiscal e tributos: pendência independente, fora deste ciclo. Nenhum valor tributário presumido.</p><p>Leitura paginada não transacional; confirme alterações na origem. Este relatório não certifica fechamento.</p></div>
 <Button variant="outline" onClick={()=>onOpenChange(false)}>Fechar</Button>
 </DialogContent></Dialog>;
}
