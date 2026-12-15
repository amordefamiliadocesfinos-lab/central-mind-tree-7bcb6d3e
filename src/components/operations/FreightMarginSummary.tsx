import { formatCurrency } from '@/lib/utils';
import { freightMargin } from '@/lib/financial/freightMargin';

export function FreightMarginSummary({ charged, cost }: { charged: number; cost: number | null }) {
  const margin = freightMargin(charged, cost);
  return (
    <div className="space-y-1 rounded-md border bg-muted/20 p-3 text-sm" aria-live="polite">
      <div className="flex justify-between gap-2"><span>Frete cobrado do cliente</span><span>{formatCurrency(charged)}</span></div>
      <div className="flex justify-between gap-2"><span>Custo real do frete</span><span>{cost == null ? 'Não informado' : formatCurrency(cost)}</span></div>
      {margin == null ? <p className="text-xs text-muted-foreground">Informe o custo efetivo para apurar a diferença.</p> :
        <div className="flex justify-between gap-2 border-t pt-2 font-medium">
          <span>{margin > 0 ? 'Economia no frete' : margin < 0 ? 'Perda no frete' : 'Diferença no frete'}</span>
          <span className={margin > 0 ? 'text-emerald-600' : margin < 0 ? 'text-destructive' : ''}>{margin > 0 ? '+' : ''}{formatCurrency(margin)}</span>
        </div>}
      <p className="text-xs text-muted-foreground">A diferença logística não altera o total negociado com o cliente.</p>
    </div>
  );
}
