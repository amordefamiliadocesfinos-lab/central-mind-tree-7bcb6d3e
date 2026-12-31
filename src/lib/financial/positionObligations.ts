import { isConsolidatedCardPurchase, payableStatementProjection, type CardInvoiceLink } from './cardInvoiceReconciliation.ts';
import type { ProjectionEntry } from './cashProjection.ts';

// This projection is read-only. Carried balances never become financial_entries
// and have no links to payment, purchase or editing actions.
export function positionObligations(entries: ProjectionEntry[], links: CardInvoiceLink[]) {
  if (!links.length) return entries;
  const { entries: obligations, carry } = payableStatementProjection(entries, links, {});
  if (entries.some(e => isConsolidatedCardPurchase(e, links) && Number(e.value_paid) > 0)) {
    throw Error('Compra da fatura com baixa individual. Confira a fatura antes de projetar o saldo.');
  }
  if (!carry.count) return obligations;
  for (const link of links) {
    const cents = link.carriedCents - link.creditCents;
    if (cents <= 0) continue;
    obligations.push({
      id: 'saldo-fatura-' + link.bankEntryId, account_id: link.cardId, due_date: link.nextDueDate,
      description: 'Saldo de fatura transferido para o próximo vencimento', type: 'pagar',
      value: (cents / 100).toFixed(2), value_paid: 0,
    });
  }
  return obligations;
}
