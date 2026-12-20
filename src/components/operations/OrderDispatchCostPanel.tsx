import {useOrderDispatchCost} from '@/hooks/useOrderDispatchCost';
import type {Order} from '@/hooks/useOrders';
import {DISPATCH_CATEGORY_NAME, dispatchEligibility} from '@/lib/economic-engine/b4Dispatch';
import {formatCurrency} from '@/lib/utils';

const pendingLabel={
  pickup:'Retirada informada: não gera deslocamento previsto. Não confirma custo zero.',
  candidate:'Destino com possibilidade de deslocamento da empresa.',
  verify:'O destino não informa se a empresa fez o deslocamento.',
  unknown:'Destino sem indicação suficiente de deslocamento.',
};

export function OrderDispatchCostPanel({order}:{order:Order}) {
  const date=order.delivery_date||order.due_date||order.order_date||null;
  const destination=order.operational_destination??null;
  const evidence=useOrderDispatchCost(order.id,date,destination);
  const result=evidence.data;
  return <div className="rounded border p-2 space-y-1 text-sm">
    <strong>B4 · Deslocamento para expedição</strong>
    {evidence.isLoading?<p>Consultando o Financeiro…</p>:evidence.isError?<p>Não apurado: não foi possível conferir o Financeiro.</p>:<>
      {result?.amount!=null?<p>Custo pago vinculado ao pedido: <strong>{formatCurrency(result.amount)}</strong>.</p>
        :<p>Não apurado. {pendingLabel[dispatchEligibility(destination)]}</p>}
      {result?.pending&&<p className="text-muted-foreground">Há despesa vinculada ainda sem baixa integral conferida ou com vínculo inconsistente.</p>}
      {!result?.configured&&<p className="text-muted-foreground">Categoria {DISPATCH_CATEGORY_NAME} não disponível no Financeiro.</p>}
      {result?.periodPaid!=null&&result.period&&<p className="text-muted-foreground">
        Total pago na categoria em {result.period.start.slice(5,7)}/{result.period.start.slice(0,4)}: {formatCurrency(result.periodPaid)}. Referência do mês, não é somada ao pedido.
      </p>}
      {!!result?.facts.length&&<ul className="text-xs text-muted-foreground">
        {result.facts.map(f=><li key={f.entryId}>Origem: {f.entryId} · baixa em {f.paidDates.map(date=>date.split('-').reverse().join('/')).join(', ')}</li>)}
      </ul>}
    </>}
    <p className="text-xs text-muted-foreground">Leitura automática, separada do frete. Não cria lançamento nem bloqueia a expedição.</p>
  </div>;
}
