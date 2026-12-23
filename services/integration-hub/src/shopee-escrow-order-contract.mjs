// FIN-RC01-D / MP-F02 — canonical read-only bridge between Shopee escrow and Core order.
// No database writes, payout inference, receivable creation or bank reconciliation.
import {ESCROW_ACCOUNTING_FIELDS} from './shopee-escrow-accounting-fields.mjs';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SN = /^[A-Za-z0-9_-]{6,64}$/;
function cents(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^-?\d+(?:\.\d+)?$/.test(value)) return null;
  const n = Number(value), c = Math.round(n * 100);
  return Number.isFinite(n) && Number.isSafeInteger(c) && Math.abs(n * 100 - c) < 1e-6 ? c : null;
}
const missing = (reason) => ({ status: 'identity_unverified', reason, eligibleForReceivableWrite: false, bankCreditConfirmed: false, payoutSettledConfirmed: false });

/** Pure projection: a platform escrow observation, never a booked receivable or payout. */
export function projectShopeeEscrowToOrder({ order, evidence, expectedChannelAccountId, expectedShopId }) {
  if (!order || !evidence || typeof expectedChannelAccountId !== 'string' || !UUID.test(expectedChannelAccountId)) return missing('missing_identity');
  if (!UUID.test(order.id ?? '') || order.channel !== 'shopee' || order.channel_account_id !== expectedChannelAccountId ||
      evidence.channelAccountId !== expectedChannelAccountId || !SN.test(order.order_number ?? '') ||
      order.order_number !== evidence.orderSn) return missing('order_or_account_mismatch');
  if (!Number.isSafeInteger(expectedShopId) || expectedShopId <= 0 || evidence.shopId !== expectedShopId) return missing('official_shop_mismatch');
  if (evidence.status !== 'observed_platform_escrow' || evidence.sourceEndpoint !== '/api/v2/payment/get_escrow_detail' ||
      !Number.isSafeInteger(evidence.shopId) || evidence.shopId <= 0 || !Number.isFinite(Date.parse(evidence.observedAt ?? ''))) return missing('source_unverified');
  const escrowCents = cents(evidence.observedEscrowAmount);
  const grossCents = cents(order.total_value);
  if (escrowCents === null || escrowCents < 0 || grossCents === null || grossCents < 0) return missing('invalid_money');
  const fields = evidence.amounts ?? {};
  if (cents(fields.escrow_amount_after_adjustment ?? fields.escrow_amount) !== escrowCents) return missing('escrow_inconsistent');
  const amounts = {};
  for (const key of ['commission_fee','net_commission_fee','service_fee','net_service_fee','actual_shipping_fee','shopee_shipping_rebate','pix_discount']) {
    const v = fields[key];
    amounts[key] = v === null || v === undefined ? null : cents(v);
    if (v !== null && v !== undefined && amounts[key] === null) return missing('invalid_fee');
  }
  const accountingObservationsCents={};
  for(const key of ESCROW_ACCOUNTING_FIELDS){const v=cents(fields[key]);if(v!==null)accountingObservationsCents[key]=v;}
  return {
    status: 'escrow_observed_not_settled',
    orderId: order.id, orderSn: evidence.orderSn,
    channel: 'shopee', channelAccountId: expectedChannelAccountId,
    shopId: evidence.shopId, sourceEndpoint: evidence.sourceEndpoint,
    observedAt: evidence.observedAt, requestId: evidence.requestId ?? null,
    commercialGrossCents: grossCents, platformEscrowCents: escrowCents,
    grossEqualsEscrow: grossCents === escrowCents,
    feeObservationsCents: amounts, accountingObservationsCents,
    // Gross and net fees are separate observations, never additive ledger rows.
    eligibleForReceivableWrite: false, bankCreditConfirmed: false, payoutSettledConfirmed: false,
    nextGate: 'official_payout_evidence',
  };
}
