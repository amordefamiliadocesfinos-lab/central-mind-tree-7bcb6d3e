// FIN-RC01-C: isolated financial admission gate. No DB, Hub or Core writes.
// Operations owns order persistence and stock; Finance owns receivable creation.
// The eventual financial writer MUST recheck these facts atomically in PostgreSQL.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = value => typeof value === 'string' ? value.trim() : '';
const validMoney = value => typeof value === 'number' && Number.isFinite(value)
  && value > 0 && Number.isSafeInteger(Math.round(value * 100))
  && Math.abs(value * 100 - Math.round(value * 100)) < 1e-7;

export function evaluateNewShopeeReceivable({
  order, account, evidence, existingReceivables, financialWriterReady = false,
} = {}) {
  const blockers = [];
  const fail = reason => blockers.push(reason);
  if (!order || !UUID.test(text(order.id))) fail('order_identity_missing');
  if (order?.channel !== 'shopee' || order?.sale_origin !== 'shopee_open_platform') fail('not_new_hub_order');
  if (!UUID.test(text(order?.channel_account_id))
    || !text(order?.order_number)) fail('seller_order_identity_missing');
  if (!account || account.id !== order?.channel_account_id
    || account.platform !== 'shopee' || account.active !== true) fail('canonical_account_unverified');
  if (order?.deleted_at || ['cancelado', 'cancelled', 'devolvido', 'refunded'].includes(order?.status))
    fail('order_not_eligible');
  if (!validMoney(order?.total_value)) fail('gross_amount_unverified');
  // Buyer payment and Shopee logistics events are NOT proof of bank cash.
  // Only a trusted, independent financial-commercial evidence review may admit an obligation.
  if (!evidence || evidence.orderId !== order?.id
    || evidence.channelAccountId !== order?.channel_account_id
    || evidence.externalOrderId !== order?.order_number
    || evidence.source !== 'shopee_order_detail_verified'
    || evidence.commercialObligationConfirmed !== true
    || !text(evidence.verifiedAt)) fail('commercial_obligation_not_verified');
  // Fail closed if the ledger read is unavailable or if any receivable exists,
  // including cancelled FIN14 entries. Never "repair" historical orders here.
  if (!Array.isArray(existingReceivables)) fail('ledger_read_unavailable');
  else if (existingReceivables.length > 0) fail('receivable_already_exists_review');
  if (financialWriterReady !== true) fail('financial_writer_not_authorized');
  return Object.freeze({
    eligible: blockers.length === 0,
    blockers: Object.freeze(blockers),
    ...(blockers.length === 0 ? {
      intent: Object.freeze({
        orderId: order.id,
        channelAccountId: order.channel_account_id,
        externalOrderId: order.order_number,
        grossCents: Math.round(order.total_value * 100),
        cashAction: null,
        settlementAction: null,
        idempotency: 'unique_financial_receivable_per_order',
      }),
    } : {}),
  });
}

export const FIN_RC01_C_BOUNDARY = Object.freeze({
  phase: 'candidate_not_connected',
  owner: 'finance',
  operationsWriterUnchanged: true,
  mayCreateBankMovement: false,
  mayBackfillHistory: false,
  requiresAtomicLedgerRecheck: true,
  requiresAuthorizedFinancialWriter: true,
});
