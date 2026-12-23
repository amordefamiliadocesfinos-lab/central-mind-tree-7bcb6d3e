import { readLiveShopeeOauthConnection } from './core-bridge.mjs';
import { decryptShopeeToken } from './shopee-token-crypto.mjs';
import { createShopeeFinanceOrderEvidenceRead } from './shopee-finance-order-evidence-read.mjs';
import { readShopeeWalletEvidence, walletDateRange, WALLET_UNAVAILABLE_REASONS } from './shopee-payment-wallet-readonly.mjs';

export const SHOPEE_FINANCE_PATH = '/finance/shopee/escrow';
export const SHOPEE_FINANCE_WALLET_PATH = '/finance/shopee/wallet';
const CORE = 'https://xkskyutmtlhivvpfxkjg.supabase.co';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tokenPattern = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;
const numberId = value => /^\d+$/.test(String(value ?? '')) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;

export function createShopeeFinanceOrderEvidenceRoute({
  getEnv = name => process.env[name], fetchCore = globalThis.fetch,
  readConnection = readLiveShopeeOauthConnection, decryptToken = decryptShopeeToken,
  readEscrow, readWallet = readShopeeWalletEvidence, now = Date.now,
} = {}) {
  return async function route(request) {
    const wallet = request.path === SHOPEE_FINANCE_WALLET_PATH;
    const origin = request.headers?.origin;
    const expectedOrigin = getEnv('SHOPEE_FINANCE_EVIDENCE_ORIGIN');
    const allowedOrigin = typeof origin === 'string' && origin === expectedOrigin && /^https:\/\/[a-z0-9.-]+(?::\d+)?$/.test(origin);
    const headers = {
      'cache-control': 'no-store',
      'content-type': 'application/json; charset=utf-8',
      'x-content-type-options': 'nosniff',
      'vary': 'Origin',
      ...(allowedOrigin ? {'access-control-allow-origin': origin} : {}),
    };
    const send = (status, data, extra = {}) => ({status, headers: {...headers, ...extra}, body: data === null ? '' : JSON.stringify(data)});
    if (getEnv('SHOPEE_FINANCE_EVIDENCE_ENABLED') !== 'true' || (wallet && getEnv('SHOPEE_FINANCE_WALLET_ENABLED') !== 'true')) return send(404, {error:'not_found'});
    if (!allowedOrigin) return send(403, {error:'forbidden'});
    if (request.method === 'OPTIONS') return send(204, null, {
      'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'authorization',
    });
    if (request.method !== 'GET') return send(405, {error:'method_not_allowed'});
    const orderId = request.query?.order_id;
    const accountId=request.query?.channel_account_id, from=request.query?.date_from, to=request.query?.date_to;
    const validQuery=wallet?Object.keys(request.query??{}).length===3&&typeof accountId==='string'&&UUID.test(accountId)&&walletDateRange(from,to):
      Object.keys(request.query??{}).length===1&&typeof orderId==='string'&&UUID.test(orderId);
    if (!validQuery ||
        request.headers?.['transfer-encoding'] || Number(request.headers?.['content-length'] ?? 0) !== 0 || request.body) {
      return send(400, {error:'invalid_request'});
    }
    // Gateway preserves the user bearer here and uses Authorization for Cloud Run IAM.
    // Do not trust any forwarded identity claims. Core verifies the actual bearer below.
    const forwarded = request.headers?.['x-forwarded-authorization'];
    if (typeof forwarded !== 'string' || forwarded.length > 8192 || !tokenPattern.test(forwarded)) {
      return send(401, {error:'authentication_required'});
    }
    const publicKey = getEnv('SHOPEE_FINANCE_SUPABASE_PUBLIC_KEY');
    if (!publicKey) return send(503, {error:'unavailable'});
    const signal = AbortSignal.timeout(12000);
    const core = (path, init = {}) => fetchCore(new URL(path, CORE), {
      ...init, signal, redirect: 'error', headers: {
        apikey: publicKey, authorization: forwarded, accept: 'application/json',
        ...(init.body ? {'content-type':'application/json'} : {}),
      },
    });
    try {
      const roleResponse = await core('/rest/v1/rpc/current_app_user_role', {method:'POST',body:'{}'});
      if ([401,403].includes(roleResponse.status)) return send(roleResponse.status, {error:'forbidden'});
      if (!roleResponse.ok) return send(503, {error:'unavailable'});
      if (await roleResponse.json() !== 'Administrador') return send(403, {error:'forbidden'});

      const pilot = new Set((getEnv('SHOPEE_FINANCE_EVIDENCE_ACCOUNTS') ?? '').split(',').map(x=>x.trim()).filter(x=>UUID.test(x)));
      let connection = null;
      const readCanonicalShopMapping = async ({channelAccountId}) => {
          if (!pilot.has(channelAccountId)) return null;
          const params = new URLSearchParams({ id:'eq.'+channelAccountId, is_active:'is.true', select:'id,external_identifier,is_active', limit:'2' });
          const result = await core('/rest/v1/channel_accounts?'+params);
          if (!result.ok) return null;
          const rows = await result.json();
          const account = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
          if (account?.id !== channelAccountId || account.is_active !== true) return null;
          const scoped = await readConnection({channel_account_id:channelAccountId}, {timeoutMs:4000});
          if (!scoped?.ok) return null;
          const record = scoped.payload;
          const shopId = numberId(record?.shop_id);
          const partnerId = numberId(getEnv('SHOPEE_LIVE_PARTNER_ID'));
          // Core Bridge selects the active Live connection by the exact account key.
          // If the catalog has an external identifier, it must corroborate that binding.
          if (!shopId || !partnerId || numberId(record?.partner_id) !== partnerId ||
              (record.channel_account_id != null && record.channel_account_id !== channelAccountId) ||
              (account.external_identifier != null && numberId(account.external_identifier) !== shopId)) return null;
          connection = {record, channelAccountId, shopId, partnerId};
          return {channelAccountId, shopId, environment:'live', active:true};
      };
      const readScopedLiveCredentials = async ({channelAccountId,shopId}) => {
          if (connection?.channelAccountId !== channelAccountId || connection.shopId !== shopId ||
              !(Date.parse(connection.record.access_token_expires_at ?? '') > now()+60000)) return null;
          const secret = getEnv('SHOPEE_LIVE_TOKEN_ENCRYPTION_KEY'), partnerKey = getEnv('SHOPEE_LIVE_PARTNER_KEY');
          if (!secret || !partnerKey) return null;
          const accessToken = await decryptToken(connection.record.access_token_ciphertext, secret);
          return {channelAccountId, shopId, environment:'live', partnerId:connection.partnerId, partnerKey, accessToken};
      };
      if (wallet) {
        const walletUnavailable=reason=>{
          // Fixed category and validated internal account ID only. Never log provider payload or bearer.
          console.info(JSON.stringify({event:'shopee_finance_wallet_unavailable',reason,channel_account_id:accountId}));
          return send(200,{status:'unavailable',channelAccountId:accountId,reason});
        };
        const mapping=await readCanonicalShopMapping({channelAccountId:accountId});
        if(!mapping)return walletUnavailable('account_unavailable');
        const credentials=await readScopedLiveCredentials({channelAccountId:accountId,shopId:mapping.shopId});
        if(!credentials)return walletUnavailable('credentials_unavailable');
        signal.throwIfAborted();
        const result=await readWallet({...credentials,from,to,signal});
        if(result?.status==='unavailable')return walletUnavailable(WALLET_UNAVAILABLE_REASONS.includes(result.reason)?result.reason:'source_unavailable');
        if(result?.status!=='wallet_observed_readonly'||result.channelAccountId!==accountId||result.shopId!==mapping.shopId||
          result.from!==from||result.to!==to||result.eligibleForBankWrite!==false)return walletUnavailable('identity_mismatch');
        return send(200,result);
      }
      const read = createShopeeFinanceOrderEvidenceRead({
        readAuthorizedFinancialOrder: async ({orderId: id}) => {
          const params = new URLSearchParams({ id:'eq.'+id, deleted_at:'is.null', select:'id,order_number,channel,channel_account_id,total_value', limit:'2' });
          const result = await core('/rest/v1/orders?'+params);
          if (!result.ok) throw Error('order_read_denied');
          const rows = await result.json();
          return Array.isArray(rows) && rows.length === 1 && rows[0].id === id ? {order:rows[0]} : null;
        },
        readCanonicalShopMapping, readScopedLiveCredentials,
        ...(readEscrow ? {readEscrow} : {}),
      });
      const result = await read({actor:{verified:true},orderId,signal});
      if (!result?.shopeeEscrow) return send(404, {error:'not_found'});
      const item = result.shopeeEscrow;
      if (item.status !== 'escrow_observed_not_settled') return send(200,{status:'unavailable',orderId});
      return send(200, {
        status: item.status, orderId, observedAt: item.observedAt,
        commercialGrossCents: item.commercialGrossCents, platformEscrowCents: item.platformEscrowCents,
        accountingObservationsCents: item.accountingObservationsCents,
      });
    } catch {
      if(wallet)console.info(JSON.stringify({event:'shopee_finance_wallet_unavailable',reason:'transport_or_timeout',channel_account_id:accountId}));
      return send(503, {error:'unavailable',...(wallet?{reason:'transport_or_timeout'}:{})});
    }
  };
}
