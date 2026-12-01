import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyOperationalProfile, loadOperationalProfile } from '../../src/lib/admin/operational-profile-recovery.ts';

const profile = { is_active: true, auth_user_id: 'expected', role: 'Administrador' };
const found = { data: profile, error: null, status: 200 };
const missing = { data: null, error: null, status: 200 };
const gateway = { data: null, error: { message: 'gateway timeout' }, status: 504 };
const options = { timeoutMs: 30, retryDelayMs: 1, attempts: 3 };

test('504 cannot be represented as a missing operational profile', () => {
  assert.deepEqual(classifyOperationalProfile(gateway, 'expected'), { state: 'unavailable', profile: null, retryable: true });
  assert.deepEqual(classifyOperationalProfile(missing, 'expected'), { state: 'missing', profile: null });
});
test('only the exact confirmed active identity is permitted', () => {
  assert.equal(classifyOperationalProfile(found, 'expected').state, 'active');
  assert.equal(classifyOperationalProfile(found, 'another').state, 'unavailable');
  assert.equal(classifyOperationalProfile({ ...found, data: { ...profile, is_active: false } }, 'expected').state, 'unavailable');
  assert.equal(classifyOperationalProfile({ ...found, error: 'failure', status: 500 }, 'expected').profile, null);
  assert.equal(classifyOperationalProfile({ ...found, status: 403 }, 'expected').profile, null);
});
test('transient outage recovers only after successful fresh lookup', async () => {
  let calls = 0;
  const r = await loadOperationalProfile(async () => ++calls === 1 ? gateway : found, 'expected', new AbortController().signal, options);
  assert.equal(calls, 2);
  assert.deepEqual(r, { state: 'active', profile });
});
test('bounded repeated failures do not grant access', async () => {
  let calls = 0;
  const r = await loadOperationalProfile(async () => { calls++; throw Error('offline'); }, 'expected', new AbortController().signal, options);
  assert.equal(calls, 3);
  assert.equal(r.state, 'unavailable');
  assert.equal(r.profile, null);
});
test('confirmed absence and authorization failure are not automatically retried', async () => {
  for (const response of [missing, { data: null, error: 'forbidden', status: 403 }]) {
    let calls = 0;
    const r = await loadOperationalProfile(async () => { calls++; return response; }, 'expected', new AbortController().signal, options);
    assert.equal(calls, 1);
    assert.equal(r.profile, null);
  }
});
test('hung transport times out and is aborted even if transport ignores signal', async () => {
  const signals = [];
  const r = await loadOperationalProfile(signal => { signals.push(signal); return new Promise(() => {}); }, 'expected', new AbortController().signal, { timeoutMs: 5, retryDelayMs: 1, attempts: 2 });
  assert.equal(r.state, 'unavailable');
  assert.equal(signals.length, 2);
  assert.ok(signals.every(s => s.aborted));
});
test('identity change cancels late successful response and stops retries', async () => {
  const aborter = new AbortController();
  let finish;
  const pending = loadOperationalProfile(() => new Promise(resolve => { finish = resolve; }), 'expected', aborter.signal, options);
  await Promise.resolve();
  aborter.abort();
  finish(found);
  const r = await pending;
  assert.equal(r.profile, null);
  assert.equal(r.state, 'unavailable');
});
