import { useQuery } from '@tanstack/react-query';
import { readDispatchPeriodCost } from '@/hooks/useOrderDispatchCost';
import { formatCurrency } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { DispatchHybridAllocationPanel } from './DispatchHybridAllocationPanel';

export function DispatchPeriodCostPanel({month,onMonthChange}:{month:string;onMonthChange:(month:string)=>void}) {
  const valid=/^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  const query=useQuery({queryKey:['dispatch-cost-management',month],queryFn:({signal})=>readDispatchPeriodCost(month+'-01',signal),enabled:valid});
  const result=query.data;
  return <section className="rounded border p-3 space-y-2">
    <div className="flex justify-between gap-2"><h3 className="font-semibold">B4 · Deslocamento para expedição</h3><Button size="sm" variant="outline" disabled={!valid||query.isFetching} onClick={()=>query.refetch()}>Atualizar</Button></div>
    <label className="text-sm block max-w-48">Mês de referência<Input type="month" value={month} onChange={e=>onMonthChange(e.target.value)}/></label>
    {!valid?<p>Selecione um mês válido.</p>:query.isFetching?<p role="status">Consultando movimentos…</p>:query.isError?<p role="alert">Não foi possível conferir o deslocamento.</p>:result&&<>
      <p className="text-sm font-medium">Caixa · valor pago no mês</p>
      <p className="text-lg font-semibold">{result.periodPaid===null?'Não apurado':formatCurrency(result.periodPaid)}</p>
      <p className="text-sm">{!result.configured?'Categoria não encontrada.':result.movementCount?result.movementCount+' movimento(s) no mês.':'Sem movimentos visíveis nesta categoria no mês.'}</p>
    </>}
    <p className="text-xs text-muted-foreground">Total pago no mês de acordo com a categoria de deslocamento. Não é a despesa econômica do mês; uma compra a prazo pertence ao mês da competência ou data documentada. Não é frete, não é custo unitário e não é somado às despesas dos pedidos. Custo realizado por pedido somente com vínculo comprovado; rateio gerencial separado abaixo. A falta de lançamento não impede a operação.</p>
    {valid&&<DispatchHybridAllocationPanel month={month}/>}
  </section>;
}
