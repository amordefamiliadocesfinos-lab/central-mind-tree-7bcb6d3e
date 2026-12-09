// Matching suggests candidates; the operator chooses the exact financial fact.
export type ImportedCardPurchase = {
  id: string; description: string; account_id: string | null; value: number | string;
  due_date: string; import_transaction_date: string | null; import_hash: string | null;
  import_source: string | null; purchase_order_id: string | null; order_id: string | null;
  value_paid: number | string; payment_date: string | null; is_conciliated: boolean | null;
  type: string; lifecycle_status: string;
};
const day = (s: string) => Date.parse(s + 'T00:00:00Z') / 86400000;
export function invoiceDatesNear(a: string,b: string) { return Math.abs(day(a)-day(b)) <= 45; }
export function possibleImportedPurchaseCandidates(entries: readonly ImportedCardPurchase[], accountId: string, amount: number, due: string) {
  return entries.filter(e => e.type === 'pagar' && e.lifecycle_status === 'active' && e.account_id === accountId &&
    e.import_source === 'extrato_cartao' && !!e.import_hash && !e.purchase_order_id && !e.order_id &&
    Math.round(Number(e.value)*100) === Math.round(amount*100) && invoiceDatesNear(e.due_date,due) &&
    day(e.import_transaction_date ?? e.due_date) <= day(due));
}
export function importedPurchaseCandidates(entries: readonly ImportedCardPurchase[], accountId: string, amount: number, due: string) {
  return possibleImportedPurchaseCandidates(entries,accountId,amount,due)
    .filter(e => e.due_date === due || (Number(e.value_paid) === 0 && !e.payment_date && !e.is_conciliated));
}
