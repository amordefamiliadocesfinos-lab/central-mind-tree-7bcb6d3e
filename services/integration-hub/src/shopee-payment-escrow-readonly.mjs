// FIN MP-F02 / E06.7 — read-only payment evidence probe.
// Not connected to any live route, job, database write, D11 worker or receivable.
import {ESCROW_ACCOUNTING_MONEY_FIELDS,ESCROW_ACCOUNTING_REBATE_FIELDS} from './shopee-escrow-accounting-fields.mjs';
import { signShopRequest } from '../../../supabase/functions/_shared/shopee-protocol.mjs';

export const SHOPEE_ESCROW_ENDPOINT = '/api/v2/payment/get_escrow_detail';
const MONEY_FIELDS = Object.freeze([...new Set([
  'escrow_amount', 'escrow_amount_after_adjustment',
  'buyer_total_amount', 'original_cost_of_goods_sold',
  'commission_fee', 'net_commission_fee',
  'service_fee', 'net_service_fee',
  'seller_transaction_fee', 'credit_card_transaction_fee',
  'pay_per_sale', 'actual_shipping_fee',
  'buyer_paid_shipping_fee', 'shopee_shipping_rebate',
  'voucher_from_seller', 'remaining_voucher', 'pix_discount', ...ESCROW_ACCOUNTING_MONEY_FIELDS,
])]);
function money(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^-?\d+(?:\.\d+)?$/.test(value)) return null;
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) <= 1e12 ? n : null;
}
function positiveId(value, label) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) throw new TypeError(label + ' must be a positive safe integer');
  return n;
}
function requiredText(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(label + ' is required');
  return value.trim();
}

/** Extract financial evidence without silently summing gross/net fee fields or creating receivables. */
export function normalizeShopeeEscrowEvidence(payload, { orderSn, channelAccountId, shopId, observedAt }) {
  const requested = requiredText(orderSn, 'orderSn');
  const account = requiredText(channelAccountId, 'channelAccountId');
  const error = typeof payload?.error === 'string' ? payload.error.trim() : '';
  if (error) return { status: 'api_error', code: error, orderSn: requested, channelAccountId: account };
  const response = payload?.response;
  const observedOrderSn = response?.order_sn ?? response?.escrow_detail?.order_sn ?? null;
  if (observedOrderSn !== requested) {
    return { status: 'unverified_order_identity', orderSn: requested, channelAccountId: account };
  }
  const income = response?.order_income ?? response?.escrow_detail?.order_income;
  if (!income || typeof income !== 'object' || Array.isArray(income)) {
    return { status: 'missing_order_income', orderSn: requested, channelAccountId: account };
  }
  const amounts = Object.fromEntries(MONEY_FIELDS.map(field => [field, money(income[field])]));
  const rebate=income.seller_product_rebate;
  for(const [key,field] of Object.entries(ESCROW_ACCOUNTING_REBATE_FIELDS))amounts[key]=rebate&&typeof rebate==='object'&&!Array.isArray(rebate)?money(rebate[field]):null;
  const net = amounts.escrow_amount_after_adjustment ?? amounts.escrow_amount;
  return {
    status: net === null ? 'missing_escrow_amount' : 'observed_platform_escrow',
    orderSn: requested,
    channelAccountId: account,
    shopId: positiveId(shopId, 'shopId'),
    sourceEndpoint: SHOPEE_ESCROW_ENDPOINT,
    observedAt: requiredText(observedAt, 'observedAt'),
    requestId: typeof payload?.request_id === 'string' ? payload.request_id : null,
    amounts,
    observedEscrowAmount: net,
    // Escrow is a platform financial observation, NOT a bank credit or a settled receivable.
    bankCreditConfirmed: false,
    payoutSettledConfirmed: false,
  };
}

/** Authorized server-only GET. No persistence, token refresh, live route or schedule. */
export async function readShopeeEscrowEvidence({
  apiBaseUrl = 'https://partner.shopeemobile.com',
  partnerId, partnerKey, accessToken, shopId, channelAccountId, orderSn,
  fetchImpl = globalThis.fetch, timestamp, observedAt = new Date().toISOString(),
}) {
  const host = new URL(apiBaseUrl).origin;
  if (host !== 'https://partner.shopeemobile.com') throw new TypeError('only official Shopee Live API is permitted');
  const sn = requiredText(orderSn, 'orderSn');
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(sn)) throw new TypeError('invalid orderSn');
  if (typeof fetchImpl !== 'function') throw new TypeError('fetchImpl required');
  const pid = positiveId(partnerId, 'partnerId');
  const sid = positiveId(shopId, 'shopId');
  const token = requiredText(accessToken, 'accessToken');
  const signed = await signShopRequest({
    partnerId: pid, partnerKey: requiredText(partnerKey, 'partnerKey'),
    path: SHOPEE_ESCROW_ENDPOINT, accessToken: token, shopId: sid, timestamp,
  });
  const url = new URL(SHOPEE_ESCROW_ENDPOINT, host);
  for (const [name, value] of Object.entries({
    partner_id: pid, shop_id: sid, timestamp: signed.timestamp,
    access_token: token, sign: signed.sign, order_sn: sn,
  })) url.searchParams.set(name, String(value));
  const res = await fetchImpl(url, { method: 'GET', headers: { Accept: 'application/json' } });
  if (!res?.ok) return { status: 'http_error', httpStatus: res?.status ?? null };
  let payload;
  try { payload = await res.json(); } catch { return { status: 'invalid_json' }; }
  return normalizeShopeeEscrowEvidence(payload, {
    orderSn: sn, channelAccountId, shopId: sid, observedAt,
  });
}
