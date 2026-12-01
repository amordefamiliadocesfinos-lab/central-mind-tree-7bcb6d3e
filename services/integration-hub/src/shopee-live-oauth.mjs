import {
  consumeLiveShopeeOauthState,
  createLiveShopeeOauthState,
  sha256Hex,
  upsertLiveShopeeOauthConnection,
  upsertLiveShopeeShopSnapshot,
} from './core-bridge.mjs';
import {
  exchangeToken,
  getShopInfo,
  parseShopeeError,
  refreshToken,
  signPublicRequest,
} from './connectors/shopee-protocol.mjs';

const API_BASE_URL = 'https://partner.shopeemobile.com';
const AUTH_PATH = '/api/v2/shop/auth_partner';
const SELLER_AUTH_URL = 'https://open.shopee.com.br/auth';
const TOKEN_PATH = '/api/v2/auth/token/get';
const REFRESH_PATH = '/api/v2/auth/access_token/get';
const SHOP_INFO_PATH = '/api/v2/shop/get_shop_info';
const STATE_TTL_MS = 10 * 60 * 1000;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ACCESS_TOKEN_FALLBACK_TTL_MS = 4 * 60 * 60 * 1000;
const STATE_COOKIE = '__Host-pc_shopee_live_state';
const VIVIANE = Object.freeze({ account: '8a8ad166-0317-4597-8be6-e43fb46b4d1b', shop: 531736366 });
const ADAO = Object.freeze({ account: 'b4027369-5abf-4ac1-ab24-862334fae892', shop: 1156446003 });
const ADAO_START = '/shopee/live/oauth/adao/start';
// Celivio/Neto is one account. The shop ID is deliberately unknown until authenticated
// verification; no OAuth path is usable without an explicit, unique server-side shop ID.
const CELIVIO_ACCOUNT_ID = 'd26c7a30-aa4a-4441-8012-600d70453689';
const CELIVIO_START = '/shopee/live/oauth/celivio/start';
// Preliminary owner-confirmed Priscila identifiers; Live shop identity remains subject to official API ratification.
const PRISCILA = Object.freeze({ account: 'f81cb160-badf-4382-863e-b8fd78bdfe7a', shop: 255964662 });
const PRISCILA_START = '/shopee/live/oauth/priscila/start';

function tokenShopIdentity(payload, expectedShop) {
  const scalar = payload?.shop_id;
  const list = payload?.shop_id_list;
  if (scalar != null && Number(scalar) !== expectedShop) return false;
  if (list != null && (!Array.isArray(list) || list.length !== 1 || Number(list[0]) !== expectedShop)) return false;
  return scalar != null || list != null ? true : null;
}

function shopIdentityConfirmed(payload, expectedShop, tokenIdentity, strict) {
  if (payload?.shop_id != null) return Number(payload.shop_id) === expectedShop;
  // Successful signed get_shop_info is scoped to expectedShop; strict onboarding
  // additionally requires explicit identity in the token response when the read omits it.
  return !strict || tokenIdentity === true;
}

const HTML_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
  'Content-Type': 'text/html; charset=utf-8',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
});

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function html(status, title, message, extraHeaders = {}) {
  return {
    status,
    headers: { ...HTML_HEADERS, ...extraHeaders },
    body: `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(title)}</title></head><body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></main></body></html>`,
  };
}

function redirect(location, state) {
  return {
    status: 302,
    headers: {
      'Cache-Control': 'no-store',
      'Location': location,
      'Referrer-Policy': 'no-referrer',
      'Set-Cookie': `${STATE_COOKIE}=${encodeURIComponent(state)}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax`,
      'X-Content-Type-Options': 'nosniff',
    },
    body: '',
  };
}

function clearStateCookie() {
  return `${STATE_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

function readCookie(headers, name) {
  const header = headers?.cookie ?? headers?.Cookie ?? '';
  if (typeof header !== 'string' || header.length === 0) return null;
  for (const segment of header.split(';')) {
    const [rawName, ...rest] = segment.trim().split('=');
    if (rawName !== name) continue;
    try { return decodeURIComponent(rest.join('=')); } catch { return null; }
  }
  return null;
}

function requiredEnv(getEnv, name) {
  const value = getEnv(name);
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value.trim();
}

function positiveIntegerEnv(getEnv, name) {
  const value = Number(requiredEnv(getEnv, name));
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`Invalid ${name}`);
  return value;
}

function bytesToBase64Url(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

function randomState() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

async function encryptionKey(secret) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt']);
}

async function encryptToken(token, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await encryptionKey(secret);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(token),
  ));
  return `${bytesToBase64Url(iv)}.${bytesToBase64Url(ciphertext)}`;
}

function accessTokenExpiry(expireIn, nowMs) {
  const seconds = Number(expireIn);
  if (Number.isFinite(seconds) && seconds > 0 && seconds <= 7 * 24 * 60 * 60) {
    return new Date(nowMs + seconds * 1000).toISOString();
  }
  return new Date(nowMs + ACCESS_TOKEN_FALLBACK_TTL_MS).toISOString();
}

function epochSecondsToIso(value) {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0
    ? new Date(seconds * 1000).toISOString()
    : null;
}

function normalizedQuery(request, name) {
  const value = request?.query?.[name];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

async function buildLiveAuthorizeUrl({ partnerId, partnerKey, redirectUri, sign = signPublicRequest }) {
  const signature = await sign({
    partnerId,
    partnerKey,
    path: AUTH_PATH,
  });
  const url = new URL(AUTH_PATH, API_BASE_URL);
  url.searchParams.set('partner_id', String(partnerId));
  url.searchParams.set('redirect', redirectUri);
  url.searchParams.set('timestamp', String(signature.timestamp));
  url.searchParams.set('sign', signature.sign);
  return url.toString();
}

// Shopee's seller authorization endpoint returns the opaque state unchanged on the
// registered redirect. Keep the fixed Priscila target and Hub-owned state/cookie;
// existing accounts continue to use their proven signed legacy entry point.
function buildPriscilaSellerAuthorizationUrl({ partnerId, redirectUri, state }) {
  const url = new URL(SELLER_AUTH_URL);
  url.searchParams.set('partner_id', String(partnerId));
  url.searchParams.set('auth_type', 'seller');
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  return url.toString();
}

export function createShopeeLiveOauthHandler({
  getEnv = (name) => process.env[name],
  now = Date.now,
  createState = createLiveShopeeOauthState,
  consumeState = consumeLiveShopeeOauthState,
  persistConnection = upsertLiveShopeeOauthConnection,
  persistSnapshot = upsertLiveShopeeShopSnapshot,
  exchange = exchangeToken,
  refresh = refreshToken,
  readShop = getShopInfo,
  sign = signPublicRequest,
  makeState = randomState,
  encrypt = encryptToken,
  logger = (entry) => console.info(JSON.stringify(entry)),
} = {}) {
  return async function handleShopeeLiveOauthRequest(request) {
    const path = String(request?.path ?? '/');
    const method = String(request?.method ?? 'GET').toUpperCase();
    if (path !== '/shopee/live/oauth/start' && path !== ADAO_START && path !== CELIVIO_START && path !== PRISCILA_START && path !== '/shopee/live/oauth/callback') return null;
    if (method !== 'GET') return html(405, 'Método não permitido', 'Esta rota aceita somente GET.');

    try {
      const partnerId = positiveIntegerEnv(getEnv, 'SHOPEE_LIVE_PARTNER_ID');
      const partnerKey = requiredEnv(getEnv, 'SHOPEE_LIVE_PARTNER_KEY');
      const redirectUri = requiredEnv(getEnv, 'SHOPEE_LIVE_REDIRECT_URI');
      let channelAccountId = requiredEnv(getEnv, 'SHOPEE_LIVE_CHANNEL_ACCOUNT_ID');
      if (partnerId !== 2047685 || channelAccountId !== VIVIANE.account) return html(503, 'Configuração OAuth inválida', 'O piloto não corresponde à configuração autorizada.');
      const adaoEnabled = String(getEnv('SHOPEE_LIVE_ADAO_OAUTH_ENABLED') ?? '').trim().toLowerCase() === 'true';
      const celivioEnabled = String(getEnv('SHOPEE_LIVE_CELIVIO_OAUTH_ENABLED') ?? '').trim().toLowerCase() === 'true';
      // Opt-in only: an unset flag never creates a state, even if a caller knows the route.
      const priscilaEnabled = String(getEnv('SHOPEE_LIVE_PRISCILA_OAUTH_ENABLED') ?? '').trim().toLowerCase() === 'true';
      const priscilaShopId = Number(getEnv('SHOPEE_LIVE_PRISCILA_SHOP_ID'));
      const priscilaConfigured = priscilaEnabled && Number.isSafeInteger(priscilaShopId)
        && priscilaShopId === PRISCILA.shop && priscilaShopId !== VIVIANE.shop
        && priscilaShopId !== ADAO.shop;
      // Never infer a shop ID from a public callback, an account name or a legacy mapping.
      const celivioShopId = Number(getEnv('SHOPEE_LIVE_CELIVIO_SHOP_ID'));
      const celivioConfigured = celivioEnabled && Number.isSafeInteger(celivioShopId)
        && celivioShopId > 0 && celivioShopId !== VIVIANE.shop && celivioShopId !== ADAO.shop;
      const CELIVIO = Object.freeze({ account: CELIVIO_ACCOUNT_ID, shop: celivioShopId });
      const priscilaUnique = !Number.isSafeInteger(celivioShopId) || celivioShopId !== PRISCILA.shop;
      const tokenEncryptionSecret = requiredEnv(getEnv, 'SHOPEE_LIVE_TOKEN_ENCRYPTION_KEY');

      if (path === '/shopee/live/oauth/start' || path === ADAO_START || path === CELIVIO_START || path === PRISCILA_START) {
        if (Object.keys(request?.query ?? {}).length) return html(400, 'Destino inválido', 'A rota não aceita seleção pública de destino.');
        const target = path === ADAO_START ? ADAO
          : path === CELIVIO_START ? CELIVIO : path === PRISCILA_START ? PRISCILA : VIVIANE;
        if (target === ADAO && !adaoEnabled) return html(503, 'OAuth Adão desabilitado', 'O destino não está habilitado no servidor.');
        if (target === CELIVIO && !celivioConfigured) return html(503, 'OAuth Celivio indisponível', 'A conta e loja precisam ser verificadas e habilitadas no servidor.');
        if (target === PRISCILA && (!priscilaConfigured || !priscilaUnique)) return html(503, 'OAuth Priscila indisponível', 'A conta e loja precisam ser verificadas e habilitadas no servidor.');
        channelAccountId = target.account;
        // Prefix + persisted account bind the opaque state to the immutable shop/partner allowlist.
        const state = target === ADAO ? `adao.${makeState()}`
          : target === CELIVIO ? `celivio.${makeState()}`
          : target === PRISCILA ? `priscila.${makeState()}` : makeState();
        const stateHash = sha256Hex(state);
        const expiresAt = new Date(now() + STATE_TTL_MS).toISOString();
        const persisted = await createState({
          channel_account_id: channelAccountId,
          state_hash: stateHash,
          expires_at: expiresAt,
        });
        if (!persisted?.ok) {
          return html(503, 'Shopee Live indisponível', 'Não foi possível iniciar a autorização com segurança.');
        }

        const authorizationUrl = target === PRISCILA
          ? buildPriscilaSellerAuthorizationUrl({ partnerId, redirectUri, state })
          : await buildLiveAuthorizeUrl({ partnerId, partnerKey, redirectUri, sign });
        return redirect(authorizationUrl, state);
      }

      const code = normalizedQuery(request, 'code');
      const shopIdRaw = normalizedQuery(request, 'shop_id');
      const mainAccountIdRaw = normalizedQuery(request, 'main_account_id');
      const shopId = shopIdRaw === null ? null : Number(shopIdRaw);
      const mainAccountId = mainAccountIdRaw === null ? null : Number(mainAccountIdRaw);
      const state = readCookie(request?.headers, STATE_COOKIE);
      const cleared = { 'Set-Cookie': clearStateCookie() };
      // Unprefixed base64url state is the only valid Viviane legacy form.
      // Never route an unknown dotted prefix to Viviane.
      const target = state?.startsWith('adao.') ? ADAO
        : state?.startsWith('celivio.') ? CELIVIO
        : state?.startsWith('priscila.') ? PRISCILA
        : state && !state.includes('.') ? VIVIANE : null;
      if (!target) return html(409, 'Estado incompatível', 'A autorização não corresponde a uma conta reconhecida.', cleared);
      // Fixed rejection reasons for Celivio only. Never log callback query, cookie,
      // authorization code, state, tokens, shop identity, or arbitrary error text.
      const logCelivioRejection = (reason, status) => {
        if (target !== CELIVIO) return;
        // Diagnostic delivery must never change OAuth control flow or response.
        try {
          logger({ event: 'shopee_live_celivio_oauth_rejected', reason, status });
        } catch {
          // Deliberately fail closed without falling back to sensitive payload logging.
        }
      };
      const rejectCallback = (reason, status, title, message) => {
        logCelivioRejection(reason, status);
        return html(status, title, message, cleared);
      };
      if (target === ADAO && !adaoEnabled) return html(409, 'Destino desabilitado', 'A autorização não está habilitada no servidor.', cleared);
      if (target === CELIVIO && !celivioConfigured) return rejectCallback('celivio_disabled', 409, 'Destino desabilitado', 'A loja Celivio não está confirmada ou habilitada.');
      if (target === PRISCILA && (!priscilaConfigured || !priscilaUnique)) return html(409, 'Destino desabilitado', 'A loja Priscila não está confirmada ou habilitada.', cleared);
      const queryState = normalizedQuery(request, 'state');
      if (queryState !== null && queryState !== state) return rejectCallback('state_query_mismatch', 409, 'Estado incompatível', 'O callback não corresponde ao navegador que iniciou a autorização.');
      if (['channel_account_id', 'account', 'target', 'partner_id'].some(key => Object.hasOwn(request?.query ?? {}, key))) return rejectCallback('public_target_rejected', 400, 'Destino inválido', 'O destino deve ser resolvido pelo state.');

      if (!code || (!shopId && !mainAccountId) || !state) {
        return rejectCallback('callback_missing_required', 400, 'Autorização Shopee incompleta', 'O retorno OAuth não trouxe os dados necessários para validação.');
      }
      if (shopId !== null && (!Number.isSafeInteger(shopId) || shopId <= 0)) {
        return rejectCallback('invalid_callback_shop_id', 400, 'Autorização Shopee inválida', 'O shop_id retornado é inválido.');
      }
      if (mainAccountId !== null && (!Number.isSafeInteger(mainAccountId) || mainAccountId <= 0)) {
        return rejectCallback('invalid_callback_main_account_id', 400, 'Autorização Shopee inválida', 'O main_account_id retornado é inválido.');
      }

      const consumed = await consumeState({ state_hash: sha256Hex(state) });
      if (!consumed?.ok) {
        const status = consumed?.status === 409 ? 409 : 503;
        if (status === 409) logCelivioRejection('state_invalid_or_consumed', status);
        return html(
          status,
          status === 409 ? 'Autorização Shopee expirada' : 'Shopee Live indisponível',
          status === 409
            ? 'O estado OAuth expirou ou já foi utilizado. Inicie novamente pelo Painel Central.'
            : 'Não foi possível validar o estado OAuth no Core.',
          cleared,
        );
      }

      const canonicalAccountId = consumed.payload?.channel_account_id;
      if (canonicalAccountId !== target.account) {
        return rejectCallback('state_account_mismatch', 409, 'Autorização Shopee rejeitada', 'A autorização não corresponde à conta piloto configurada.');
      }

      channelAccountId = canonicalAccountId;
      const protectedConsent = consumed.payload?.consent_mode === 'protected';
      const consentAttemptId = consumed.payload?.consent_attempt_id;
      const consentEnabled = getEnv('SHOPEE_U03_CONSENT_ENABLED') === 'true';
      if ((consentEnabled && !['protected','legacy'].includes(consumed.payload?.consent_mode))
          || (protectedConsent && (!consentEnabled || typeof consentAttemptId !== 'string' || !/^[0-9a-f-]{36}$/i.test(consentAttemptId)))) {
        return rejectCallback('consent_scope_unconfirmed',409,'Consentimento não confirmado','Consulte a autorização e o estado no Core antes de repetir.');
      }
      if (shopId !== null && shopId !== target.shop) return rejectCallback('callback_shop_mismatch', 409, 'Loja incompatível', 'O shop_id não corresponde ao destino autorizado.');
      const tokenResult = await exchange({
        apiBaseUrl: API_BASE_URL,
        tokenPath: TOKEN_PATH,
        partnerId,
        partnerKey,
        code,
        shopId,
        mainAccountId,
      });
      if (!tokenResult.response.ok || parseShopeeError(tokenResult.payload)) {
        logger({
          event: 'shopee_live_token_exchange_rejected',
          status: tokenResult.response.status,
          error: typeof tokenResult.payload?.error === 'string' ? tokenResult.payload.error : null,
          request_id: tokenResult.payload?.request_id ? String(tokenResult.payload.request_id) : null,
        });
        return html(502, 'Falha ao obter token Shopee', 'A Shopee recusou a troca do código de autorização. Nenhum efeito operacional foi aplicado.', cleared);
      }

      const accessToken = String(tokenResult.payload?.access_token ?? '');
      const refreshTokenValue = String(tokenResult.payload?.refresh_token ?? '');
      const tokenIdentity = tokenShopIdentity(tokenResult.payload, target.shop);
      const tokenShopIds = Array.isArray(tokenResult.payload?.shop_id_list)
        ? tokenResult.payload.shop_id_list.map(Number)
        : tokenResult.payload?.shop_id != null ? [Number(tokenResult.payload.shop_id)] : [];
      const effectiveShopId = shopId ?? (tokenShopIds.length === 1 ? tokenShopIds[0] : null);
      if (effectiveShopId !== target.shop || tokenIdentity === false) return rejectCallback('token_shop_identity_mismatch', 409, 'Identidade incompatível', 'A resposta não identifica uma única loja autorizada.');
      if (!accessToken || !refreshTokenValue || !effectiveShopId) {
        return html(502, 'Resposta OAuth incompleta', 'A Shopee não retornou access_token, refresh_token e shop_id suficientes.', cleared);
      }

      const firstRead = await readShop({
        apiBaseUrl: API_BASE_URL,
        shopInfoPath: SHOP_INFO_PATH,
        partnerId,
        partnerKey,
        accessToken,
        shopId: effectiveShopId,
      });
      if (!firstRead.response.ok || parseShopeeError(firstRead.payload)) {
        return html(502, 'OAuth concluído, leitura falhou', 'Os tokens foram obtidos, mas get_shop_info não respondeu com sucesso.', cleared);
      }

      if (!shopIdentityConfirmed(firstRead.payload, target.shop, tokenIdentity, target !== VIVIANE)) return rejectCallback('shop_info_identity_mismatch', 409, 'Loja incompatível', 'A leitura não confirmou a identidade esperada.');
      const firstObservedAt = new Date(now()).toISOString();
      const firstSnapshot = await persistSnapshot({
        channel_account_id: channelAccountId,
        external_entity_id: String(effectiveShopId),
        request_id: firstRead.payload?.request_id ? String(firstRead.payload.request_id) : null,
        observed_at: firstObservedAt,
        payload: firstRead.payload,
        payload_hash: sha256Hex(firstRead.rawText),
      });
      if (!firstSnapshot?.ok) {
        return html(503, 'Leitura concluída, auditoria falhou', 'A leitura foi bem-sucedida, mas o Raw Snapshot Live não pôde ser persistido.', cleared);
      }

      const firstNowMs = now();
      const firstNowIso = new Date(firstNowMs).toISOString();
      const initialConnection = await persistConnection({
        ...(protectedConsent ? {consent_attempt_id: consentAttemptId} : {}),
        channel_account_id: channelAccountId,
        partner_id: partnerId,
        shop_id: effectiveShopId,
        main_account_id: mainAccountId,
        merchant_id: firstRead.payload?.merchant_id ? Number(firstRead.payload.merchant_id) : null,
        access_token_ciphertext: await encrypt(accessToken, tokenEncryptionSecret),
        refresh_token_ciphertext: await encrypt(refreshTokenValue, tokenEncryptionSecret),
        access_token_expires_at: accessTokenExpiry(tokenResult.payload?.expire_in, firstNowMs),
        refresh_token_expires_at: new Date(firstNowMs + REFRESH_TTL_MS).toISOString(),
        authorization_expires_at: epochSecondsToIso(firstRead.payload?.expire_time),
        shop_name: firstRead.payload?.shop_name ? String(firstRead.payload.shop_name) : null,
        region: firstRead.payload?.region ? String(firstRead.payload.region) : null,
        shop_status: firstRead.payload?.status ? String(firstRead.payload.status) : null,
        last_authenticated_at: firstNowIso,
        last_refreshed_at: null,
      });
      if (!initialConnection?.ok) {
        return html(503, 'Leitura concluída, persistência falhou', 'OAuth e get_shop_info funcionaram, mas a conexão Live não pôde ser persistida.', cleared);
      }

      // A governed consent persists its new pair once. Do not rotate it
      // again in this callback: recurrence will renew under a D11 receipt.
      if (protectedConsent) return html(200,'Shopee Live conectado',
        'Consentimento e leitura oficial persistidos. A recorrência permanece condicionada à política e à autorização operacional.',cleared);
      const refreshResult = await refresh({
        apiBaseUrl: API_BASE_URL,
        refreshPath: REFRESH_PATH,
        partnerId,
        partnerKey,
        refreshToken: refreshTokenValue,
        shopId: effectiveShopId,
      });
      if (!refreshResult.response.ok || parseShopeeError(refreshResult.payload)) {
        return html(502, 'Leitura concluída, renovação falhou', 'OAuth e get_shop_info funcionaram, mas a renovação do token Live falhou.', cleared);
      }

      const refreshedAccessToken = String(refreshResult.payload?.access_token ?? '');
      const refreshedRefreshToken = String(refreshResult.payload?.refresh_token ?? '');
      if (!refreshedAccessToken || !refreshedRefreshToken) {
        return html(502, 'Renovação incompleta', 'A Shopee não retornou o novo par de tokens esperado.', cleared);
      }

      const refreshedIdentity = tokenShopIdentity(refreshResult.payload, target.shop);
      if (refreshedIdentity === false) return rejectCallback('refresh_shop_identity_mismatch', 409, 'Renovação incompatível', 'A renovação não identifica a loja autorizada.');

      const refreshedRead = await readShop({
        apiBaseUrl: API_BASE_URL,
        shopInfoPath: SHOP_INFO_PATH,
        partnerId,
        partnerKey,
        accessToken: refreshedAccessToken,
        shopId: effectiveShopId,
      });
      if (!refreshedRead.response.ok || parseShopeeError(refreshedRead.payload)) {
        return html(502, 'Renovação concluída, releitura falhou', 'O token foi renovado, mas a releitura de get_shop_info falhou.', cleared);
      }

      if (!shopIdentityConfirmed(refreshedRead.payload, target.shop, refreshedIdentity, target !== VIVIANE)) return rejectCallback('refreshed_shop_info_identity_mismatch', 409, 'Loja incompatível', 'A releitura não confirmou a identidade esperada.');
      const refreshedObservedAt = new Date(now()).toISOString();
      const refreshedSnapshot = await persistSnapshot({
        channel_account_id: channelAccountId,
        external_entity_id: String(effectiveShopId),
        request_id: refreshedRead.payload?.request_id ? String(refreshedRead.payload.request_id) : null,
        observed_at: refreshedObservedAt,
        payload: refreshedRead.payload,
        payload_hash: sha256Hex(refreshedRead.rawText),
      });
      if (!refreshedSnapshot?.ok) {
        return html(503, 'Releitura concluída, auditoria falhou', 'A segunda leitura foi bem-sucedida, mas o Raw Snapshot Live não pôde ser persistido.', cleared);
      }

      const refreshedNowMs = now();
      const refreshedNowIso = new Date(refreshedNowMs).toISOString();
      const finalConnection = await persistConnection({
        channel_account_id: channelAccountId,
        partner_id: partnerId,
        shop_id: effectiveShopId,
        main_account_id: mainAccountId,
        merchant_id: refreshedRead.payload?.merchant_id ? Number(refreshedRead.payload.merchant_id) : null,
        access_token_ciphertext: await encrypt(refreshedAccessToken, tokenEncryptionSecret),
        refresh_token_ciphertext: await encrypt(refreshedRefreshToken, tokenEncryptionSecret),
        access_token_expires_at: accessTokenExpiry(refreshResult.payload?.expire_in, refreshedNowMs),
        refresh_token_expires_at: new Date(refreshedNowMs + REFRESH_TTL_MS).toISOString(),
        authorization_expires_at: epochSecondsToIso(refreshedRead.payload?.expire_time),
        shop_name: refreshedRead.payload?.shop_name ? String(refreshedRead.payload.shop_name) : null,
        region: refreshedRead.payload?.region ? String(refreshedRead.payload.region) : null,
        shop_status: refreshedRead.payload?.status ? String(refreshedRead.payload.status) : null,
        last_authenticated_at: refreshedNowIso,
        last_refreshed_at: refreshedNowIso,
      });
      if (!finalConnection?.ok) {
        return html(503, 'Conexão validada, persistência falhou', 'A prova Live funcionou, mas os tokens renovados não puderam ser persistidos.', cleared);
      }

      return html(
        200,
        'Shopee Live conectado',
        `OAuth Live, get_shop_info, renovação de token e releitura concluídos para shop_id ${effectiveShopId}. Nenhuma projeção em Pedido, Estoque, Financeiro ou CRM foi executada.`,
        cleared,
      );
    } catch (error) {
      logger({
        event: 'shopee_live_oauth_unavailable',
        error: error instanceof Error ? error.message : 'unknown',
      });
      return html(503, 'Shopee Live indisponível', 'A configuração ou execução do OAuth Live está indisponível.');
    }
  };
}

export const handleShopeeLiveOauthRequest = createShopeeLiveOauthHandler();
