import { useEffect, useState } from 'react';
import { settledPrincipal } from '@/lib/financial/supplierCredit';
import { supabase } from '@/integrations/supabase/client';
import { BUSINESS_FINANCIAL_CONTEXT_ID } from '@/lib/financial/businessContext';
import { formatCurrency } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

type Item = {
  id: string;
  description: string;
  due_date: string;
  value: number;
  value_paid: number;
  value_supplier_credit: number;
  value_historical_settlement: number;
  purchase_installment_number: number | null;
  purchase: { internal_purchase_number: string | null } | null;
};

const dateBR = (date: string) => date.split('-').reverse().join('/');
const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function situation(item: Item, linked: boolean, today: string) {
  if (linked) return 'Fatura vinculada';
  let paid: number;
  try { paid = settledPrincipal(item); } catch { return 'Revisar'; }
  if (paid > item.value || item.value <= 0 || paid < 0) return 'Revisar';
  if (paid === item.value) return 'Quitada';
  if (paid > 0) return 'Pagamento parcial';
  return item.due_date < today ? 'Vencida' : 'Em aberto';
}

async function readPage(cardId: string, offset: number, signal: AbortSignal) {
  const { data, error } = await supabase.from('financial_entries')
    .select('id,description,due_date,value,value_paid,value_supplier_credit,value_historical_settlement,purchase_installment_number,purchase:purchase_orders!financial_entries_purchase_order_id_fkey(internal_purchase_number)')
    .eq('context_id', BUSINESS_FINANCIAL_CONTEXT_ID)
    .eq('account_id', cardId).eq('type', 'pagar').eq('lifecycle_status', 'active')
    .order('due_date').order('id').range(offset, offset + 199).abortSignal(signal);
  if (error || !data) throw Error('Consulta incompleta');
  return data;
}

export function CardPurchases({ cardId, linkedDates }: { cardId: string; linkedDates: string[] }) {
  const [expanded, setExpanded] = useState(false);
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState('');
  const [due, setDue] = useState('future');
  const [limit, setLimit] = useState(20);
  useEffect(() => {
    if (!expanded) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function read() {
      const rows: Item[] = [];
      while (!signal.aborted) {
        const page = await readPage(cardId, rows.length, signal);
        rows.push(...page);
        if (page.length < 200) break;
      }
      if (!signal.aborted) setItems(rows);
    }
    setItems(null);
    setFailed(false);
    void read().catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [expanded, cardId, revision]);

  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  const needle = normalize(query.trim());
  const results = (expanded ? items ?? [] : []).filter(item =>
    (due === 'all' || (due === 'future' ? item.due_date >= today : item.due_date === due)) &&
    normalize([item.description, item.purchase?.internal_purchase_number, item.purchase_installment_number,
      dateBR(item.due_date), situation(item, linkedDates.includes(item.due_date), today),
      formatCurrency(item.value, {maxDecimals: 2})].join(' ')).includes(needle));
  return <details className="min-w-0 rounded-lg border p-3" onToggle={e => setExpanded(e.currentTarget.open)}>
    <summary className="cursor-pointer text-sm font-semibold">Compras e parcelas por fatura</summary>
    {expanded && <div className="mt-3 space-y-3 text-sm">
      <p className="text-muted-foreground">Itens registrados neste cartão, independentemente do período do painel. Os valores compõem a fatura e não devem ser somados a ela.</p>
      {failed ? <div role="alert">Não foi possível consultar as compras. <Button variant="outline" size="sm" onClick={() => setRevision(v => v+1)}>Tentar novamente</Button></div>
        : !items ? <p role="status">Consultando compras…</p>
        : !items.length ? <p role="status">Nenhuma compra registrada neste cartão.</p>
        : <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="min-w-0">Vencimento da fatura
              <select className="mt-1 h-11 w-full min-w-0 rounded-md border bg-background px-2" value={due}
                onChange={e => {setDue(e.target.value); setLimit(20);}}>
                <option value="future">Hoje e próximos vencimentos</option>
                <option value="all">Todos os vencimentos</option>
                {[...new Set(items.map(item => item.due_date))].map(date =>
                  <option key={date} value={date}>{dateBR(date)}</option>)}
              </select>
            </label>
            <label className="min-w-0">Buscar no cartão
              <Input className="mt-1 h-11 text-base sm:text-sm" type="search" placeholder="Compra, parcela, valor ou situação"
                value={query} onChange={e => {setQuery(e.target.value); setLimit(20);}}/>
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span role="status">{results.length ? results.length === 1 ? '1 item' : results.length + ' itens' : 'Nenhum item para estes filtros.'}</span>
            <Button variant="outline" size="sm" onClick={() => {setDue('all'); setQuery(''); setLimit(20);}}>Ver tudo</Button>
          </div>
          <ul className="divide-y">{results.slice(0, limit).map(item => <li key={item.id} className="space-y-1 py-3 [overflow-wrap:anywhere]">
            <div className="flex flex-wrap justify-between gap-2">
              <strong>{item.description}</strong>
              <span className="font-semibold tabular-nums">{formatCurrency(item.value, {maxDecimals: 2})}</span>
            </div>
            <p>{item.purchase?.internal_purchase_number && item.purchase.internal_purchase_number + ' · '}
              {item.purchase_installment_number != null ? 'Parcela ' + item.purchase_installment_number : 'Parcela sem numeração'}
            </p>
            <p className="text-muted-foreground">Fatura de {dateBR(item.due_date)} · {situation(item, linkedDates.includes(item.due_date), today)}</p>
          </li>)}</ul>
          {results.length > limit && <Button variant="outline" onClick={() => setLimit(v => v+20)}>Mostrar mais</Button>}
        </>}
    </div>}
  </details>;
}
