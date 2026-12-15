// E2.1 isolated candidate. Not imported by any runtime route.
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const reply = (status) => ({ status, body: '' });
const positiveInt = n => Number.isSafeInteger(n) && n > 0;
const boundedText = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// The URL is provisioned, never derived from untrusted request headers.
// The report documents hex HMAC of URL + literal "|" + original bytes.
export function makeOrderStatusReceiver({
  enabled = false, callbackUrl, partnerId, partnerKey, persist,
  maxBodyBytes = 65536, budgetMs = 2000,
  now = () => performance.now(),
  verifyProbeUntil, wallNow = Date.now, onVerifyProbe = () => {},
  wakeAfterCommit, onWake = () => {},
} = {}) {
  let configValid = false;
  try {
    const url = new URL(callbackUrl);
    configValid = url.protocol === 'https:' && !url.username && !url.password &&
      !url.hash && positiveInt(partnerId) &&
      (typeof partnerKey === 'string' || Buffer.isBuffer(partnerKey)) &&
      partnerKey.length > 0 && typeof persist === 'function' &&
      positiveInt(maxBodyBytes) && maxBodyBytes <= 1048576 &&
      positiveInt(budgetMs) && budgetMs <= 2500 && typeof now === 'function' &&
      typeof wallNow === 'function' && typeof onVerifyProbe === 'function' &&
      (verifyProbeUntil === undefined || (Number.isFinite(verifyProbeUntil) &&
        verifyProbeUntil <= wallNow() + 15 * 60_000));
  } catch { /* refuse unconfigured receiver */ }

  return async function receive({ method, authorization, rawBody, remainingHttpMs } = {}) {
    if (enabled !== true || !configValid) return reply(503);
    if (method !== 'POST') return reply(405);
    if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) return reply(400);
    if (rawBody.length > maxBodyBytes) return reply(413);
    const start = now();
    if (typeof authorization !== 'string' || !/^[0-9a-fA-F]{64}$/.test(authorization)) return reply(401);
    const expected = createHmac('sha256', partnerKey).update(callbackUrl + '|', 'utf8').update(rawBody).digest();
    if (!timingSafeEqual(expected, Buffer.from(authorization, 'hex'))) return reply(401);

    let envelope;
    try {
      envelope = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(rawBody));
    } catch { return reply(400); }
    // A Save-time provider challenge is not an order. Only the previously
    // observed authenticated code-0 shape may bypass commercial persistence,
    // during an explicit short window. The normal code-3 path is unchanged.
    if (verifyProbeUntil !== undefined && wallNow() < verifyProbeUntil &&
        (!isObject(envelope) || envelope.code !== 3)) {
      const object = isObject(envelope);
      const hasData = object && Object.hasOwn(envelope, 'data');
      const hasShopId = object && Object.hasOwn(envelope, 'shop_id');
      const hasTimestamp = object && Object.hasOwn(envelope, 'timestamp');
      const accepted = object && envelope.code === 0 && hasData &&
        !hasShopId && !hasTimestamp && rawBody.length <= 4096 &&
        (!Object.hasOwn(envelope, 'partner_id') || envelope.partner_id === partnerId);
      const elapsed = now() - start;
      const timely = Number.isFinite(elapsed) && elapsed >= 0 && elapsed < budgetMs &&
        wallNow() < verifyProbeUntil;
      // Safe metadata only: never log the envelope, HMAC, order or shop IDs.
      try {
        onVerifyProbe({ event: 'shopee_live_verify_probe', length: rawBody.length,
          shape: object ? 'object' : 'other_json',
          code: object && Number.isInteger(envelope.code) && envelope.code >= 0 && envelope.code <= 255 ? envelope.code : null,
          hasData, hasShopId, hasTimestamp, signatureValid: true,
          accepted: accepted && timely });
      } catch { return reply(503); }
      // Recheck after metadata emission: an expired window never returns 204.
      const finalElapsed = now() - start;
      if (!timely || wallNow() >= verifyProbeUntil || !Number.isFinite(finalElapsed) ||
          finalElapsed < 0 || finalElapsed >= budgetMs) return reply(503);
      return reply(accepted ? 204 : 422);
    }
    if (!isObject(envelope) || envelope.code !== 3 || !positiveInt(envelope.shop_id) ||
        !positiveInt(envelope.timestamp) || !isObject(envelope.data) ||
        (Object.hasOwn(envelope, 'partner_id') && envelope.partner_id !== partnerId)) return reply(422);
    const data = envelope.data;
    // Initial schema candidate from E1 examples. No status-based commercial authorization.
    if (!boundedText(data.ordersn, 100) || !/^[A-Za-z0-9]+$/.test(data.ordersn) ||
        !boundedText(data.status, 64) || !/^[A-Z][A-Z0-9_]*$/.test(data.status) ||
        !positiveInt(data.update_time)) return reply(422);

    // Exclude delivery timestamp from dedupe: retries may have another delivery time.
    // Retain conflicting states and older versions as observations; no overwrite.
    const eventKey = createHash('sha256').update(JSON.stringify([
      'shopee-order-status-v1', partnerId, envelope.shop_id, data.ordersn,
      data.status, data.update_time,
    ])).digest('hex');
    const event = Object.freeze({
      schemaVersion: 1, eventKey, partnerId, shopId: envelope.shop_id,
      code: 3, orderSn: data.ordersn, status: data.status,
      updateTime: data.update_time, deliveryTime: envelope.timestamp,
    });
    const elapsed = () => now() - start;
    const remaining = budgetMs - elapsed();
    if (!Number.isFinite(remaining) || remaining <= 0) return reply(503);
    const controller = new AbortController();
    let timer;
    try {
      // Adapter contract: verify shop/partner binding and persist atomically.
      // "stored"/"duplicate" mean committed, not merely queued in memory.
      const result = await Promise.race([
        Promise.resolve().then(() => persist(event, { signal: controller.signal })),
        new Promise(resolve => { timer = setTimeout(() => {
          controller.abort(); resolve(null);
        }, remaining); }),
      ]);
      if (controller.signal.aborted || elapsed() >= budgetMs ||
          !result || result.eventKey !== eventKey ||
          !['stored', 'duplicate'].includes(result.status)) return reply(503);
      // Optional acceleration only for a new, confirmed durable commit. Reserve
      // room inside both existing ACK deadlines; never make wake a condition of ACK.
      if (result.status === 'stored' && typeof wakeAfterCommit === 'function' &&
          typeof remainingHttpMs === 'function') {
        let wakeResult = 'skipped_budget';
        try {
          const available = Math.min(budgetMs - elapsed(), remainingHttpMs());
          if (Number.isFinite(available) && available >= 250) {
            const wakeController = new AbortController();
            let wakeTimer;
            try {
              wakeResult = await Promise.race([
                Promise.resolve().then(() => wakeAfterCommit(eventKey, {signal:wakeController.signal})).then(
                  r => ['accepted','uncertain','refused'].includes(r) ? r : 'uncertain', () => 'uncertain'),
                new Promise(resolve => { wakeTimer = setTimeout(() => {wakeController.abort();resolve('timeout');}, 120); }),
              ]);
            } finally { clearTimeout(wakeTimer); wakeController.abort(); }
          }
        } catch { wakeResult = 'uncertain'; }
        try { onWake({event:'shopee_push_wake',result:wakeResult}); } catch {}
      }
      return reply(204);
    } catch {
      return reply(503);
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  };
}
