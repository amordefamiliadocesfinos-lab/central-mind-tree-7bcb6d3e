import { useMemo } from 'react';
import { ArrowUpRight, ChevronRight } from 'lucide-react';
import type { FinancialEntry } from '@/hooks/useFinancial';
import { channelTitles, openByChannel, type ChannelSelection } from '@/lib/financial/businessWorkspace';
import { formatCurrency } from '@/lib/utils';

interface Props {
  entries: FinancialEntry[];
  onOpen: (channel: ChannelSelection) => void;
  onUnassigned: () => void;
}

export function ChannelBreakdown({ entries, onOpen, onUnassigned }: Props) {
  const rows = useMemo(() => openByChannel(entries), [entries]);
  const total = rows?.reduce((sum, r) => sum + r.open, 0) ?? 0;
  return (
    <section className="min-w-0 rounded-2xl border bg-card p-4 sm:p-5" aria-label="A receber por canal">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold tracking-tight">A receber por canal</h3>
        <button
          type="button"
          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300"
          onClick={() => onOpen('all')}
        >
          Comparar <ArrowUpRight size={15} />
        </button>
      </div>
      <p className="mb-3 text-xs text-muted-foreground">Participação no saldo em aberto do período</p>
      {rows === null ? (
        <p role="status">Saldos indisponíveis.</p>
      ) : rows.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">Nenhum recebível em aberto.</p>
      ) : (
        rows.map(({ family, open }) => {
          const name = family === 'unassigned' ? 'Sem classificação de canal' : channelTitles[family];
          const percent = (open / total) * 100;
          return (
            <button
              key={family}
              type="button"
              onClick={() => (family === 'unassigned' ? onUnassigned() : onOpen(family))}
              aria-label={
                family === 'unassigned'
                  ? name + ', ' + formatCurrency(open) + '. Abrir lançamentos a receber'
                  : name + ', ' + formatCurrency(open) + '. Abrir painel do canal com período próprio'
              }
              className="group flex min-h-12 w-full items-center gap-2 rounded-lg py-2 text-left hover:bg-muted/50"
            >
              <span className="min-w-0 flex-1 space-y-1.5">
                <span className="flex flex-wrap items-center justify-between gap-1 text-sm">
                  <span>
                    {name}{' '}
                    <span className="text-xs text-muted-foreground">
                      {percent.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%
                    </span>
                  </span>
                  <strong className="font-semibold tabular-nums">{formatCurrency(open)}</strong>
                </span>
                <span className="block h-1.5 overflow-hidden rounded-full bg-muted">
                  <span className="block h-full rounded-full bg-blue-600" style={{ width: percent + '%' }} />
                </span>
              </span>
              <ChevronRight className="text-muted-foreground group-hover:text-blue-600" size={16} />
            </button>
          );
        })
      )}
    </section>
  );
}
