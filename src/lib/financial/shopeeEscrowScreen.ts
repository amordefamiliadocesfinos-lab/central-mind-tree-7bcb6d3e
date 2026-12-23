import {normalizeEscrowAccounting,type EscrowAccountingObservations} from './shopeeEscrowAccounting.ts';
export const SHOPEE_ESCROW_GATEWAY = 'https://integration-hub-oauth-bh4c23q1.ue.gateway.dev';
export type ShopeeEscrowScreenObservation = {
  status: 'escrow_observed_not_settled';
  orderId: string;
  observedAt: string;
  commercialGrossCents: number;
  platformEscrowCents: number;
  accountingObservationsCents?:EscrowAccountingObservations;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isCents(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
export async function fetchShopeeEscrowForScreen(orderId: string, jwt: string, signal: AbortSignal, request = globalThis.fetch): Promise<ShopeeEscrowScreenObservation|null> {
  if (!uuid.test(orderId) || !jwt) return null;
  const endpoint = new URL('/finance/shopee/escrow', SHOPEE_ESCROW_GATEWAY);
  endpoint.searchParams.set('order_id', orderId);
  const response = await request(endpoint, {
    method:'GET', headers:{Authorization:'Bearer '+jwt}, cache:'no-store',
    credentials:'omit', redirect:'error', signal,
  });
  if (!response.ok) return null;
  const r: unknown = await response.json();
  if (!r || typeof r !== 'object') return null;
  const value = r as Record<string, unknown>;
  if (value.status !== 'escrow_observed_not_settled' || value.orderId !== orderId ||
      typeof value.observedAt !== 'string' || !Number.isFinite(Date.parse(value.observedAt)) ||
      !isCents(value.platformEscrowCents) || !isCents(value.commercialGrossCents)) return null;
  const accountingObservationsCents=normalizeEscrowAccounting(value.accountingObservationsCents);
  return {status:value.status, orderId, observedAt:value.observedAt,
    platformEscrowCents:value.platformEscrowCents, commercialGrossCents:value.commercialGrossCents,...(accountingObservationsCents?{accountingObservationsCents}:{})};
}
