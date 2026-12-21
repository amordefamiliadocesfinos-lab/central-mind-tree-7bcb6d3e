// FIN-RC01-D: server-side composition, not a public HTTP endpoint.
// The Finance reader must enforce the caller's existing order/finance permissions.
// Both shop mapping and credentials must come from trusted server-side stores.
import { readShopeeEscrowEvidence } from './shopee-payment-escrow-readonly.mjs';
import { composeShopeeFinancialEvidence } from './shopee-financial-evidence-bridge.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORDER_SN = /^[A-Za-z0-9_-]{6,64}$/;
const validShop = id => Number.isSafeInteger(id) && id > 0;
const allowedOrder = (order, orderId) => order?.id === orderId && order?.channel === 'shopee'
  && UUID.test(order.channel_account_id ?? '') && ORDER_SN.test(order.order_number ?? '');

export function createShopeeFinanceOrderEvidenceRead({
  readAuthorizedFinancialOrder, readCanonicalShopMapping, readScopedLiveCredentials,
  readEscrow = readShopeeEscrowEvidence,
}) {
  for (const fn of [readAuthorizedFinancialOrder, readCanonicalShopMapping, readScopedLiveCredentials, readEscrow]) {
    if (typeof fn !== 'function') throw new TypeError('Missing server-side Finance read dependency');
  }

  // Actor comes from the authenticated host, never a client-provided role or account.
  return async function readOrderEvidence({ actor, orderId, signal }) {
    if (!actor || typeof orderId !== 'string' || !UUID.test(orderId)) return null;
    signal?.throwIfAborted();
    const current = await readAuthorizedFinancialOrder({ actor, orderId, signal });
    signal?.throwIfAborted();
    if (!current || current.order?.id !== orderId) return null;
    const order = current.order;
    if (!allowedOrder(order, orderId)) return { ...current, shopeeEscrow: null };

    const channelAccountId = order.channel_account_id;
    const unavailable = reason => ({
      ...current, shopeeEscrow: {
        status: 'escrow_unavailable', reason, eligibleForReceivableWrite: false,
        bankCreditConfirmed: false, payoutSettledConfirmed: false,
      },
    });
    try {
      const mapping = await readCanonicalShopMapping({ channelAccountId, signal });
      signal?.throwIfAborted();
      if (mapping?.channelAccountId !== channelAccountId || mapping.environment !== 'live' ||
          mapping.active !== true || !validShop(mapping.shopId)) return unavailable('invalid_shop_mapping');
      const shopId = mapping.shopId;
      const credentials = await readScopedLiveCredentials({ channelAccountId, shopId, signal });
      signal?.throwIfAborted();
      if (credentials?.channelAccountId !== channelAccountId || credentials.shopId !== shopId ||
          credentials.environment !== 'live') return unavailable('credential_scope_mismatch');

      const observed = await readEscrow({
        orderSn: order.order_number, channelAccountId, shopId,
        partnerId: credentials.partnerId, partnerKey: credentials.partnerKey, accessToken: credentials.accessToken,
        fetchImpl: (url, init) => globalThis.fetch(url, { ...init, redirect: 'error', signal }),
      });
      signal?.throwIfAborted();
      if (observed?.status !== 'observed_platform_escrow') return unavailable('no_official_escrow');
      const result = composeShopeeFinancialEvidence({
        order, escrowEvidence: observed, existingFinancialEvidence: current.evidence,
        expectedChannelAccountId: channelAccountId, expectedShopId: shopId,
      });
      return { ...current, shopeeEscrow: result.escrow };
    } catch {
      signal?.throwIfAborted();
      // Do not return provider exceptions: URLs may carry tokens.
      return unavailable('provider_unavailable');
    }
  };
}
