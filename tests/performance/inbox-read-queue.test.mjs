import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createInboxReadQueue } from '../../src/lib/crm/inboxReadQueue.ts';

const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const settle = async () => { for(let i=0;i<10;i++) await Promise.resolve(); };

test('automatic bursts and post-write callers share one fresh follow-up, never the old snapshot', async () => {
  const calls=[];
  const q=createInboxReadQueue(signal=>{const d=deferred();calls.push({...d,signal});return d.promise;},()=>assert.fail('unexpected'));
  const first=q.request();
  const postWrite=q.request();
  const automatic=q.request();
  const another=q.request();
  assert.equal(calls.length,1);
  calls[0].resolve(['before-write']);
  assert.deepEqual(await first,['before-write']);
  await settle();
  assert.equal(calls.length,2);
  calls[1].resolve(['after-write']);
  assert.deepEqual(await Promise.all([postWrite,automatic,another]),Array(3).fill(['after-write']));
  assert.equal(calls.length,2);
  q.stop();
});

test('a request during the follow-up needs a later snapshot',async()=>{
  const calls=[];
  const q=createInboxReadQueue(()=>{const d=deferred();calls.push(d);return d.promise;},()=>{});
  const a=q.request(),b=q.request();calls[0].resolve('a');await a;await settle();
  const c=q.request();calls[1].resolve('b');assert.equal(await b,'b');await settle();
  assert.equal(calls.length,3);calls[2].resolve('c');assert.equal(await c,'c');q.stop();
});

test('scope cancellation resolves old callers as null and aborts underlying read',async()=>{
  const d=deferred();let signal,failures=0;
  const old=createInboxReadQueue(s=>{signal=s;return d.promise;},()=>failures++);
  const a=old.request(),b=old.request();old.stop();
  assert.equal(signal.aborted,true);
  assert.deepEqual(await Promise.all([a,b]),[null,null]);
  assert.equal(await old.request(),null);
  d.resolve('obsolete');await settle();assert.equal(failures,0);
  const fresh=createInboxReadQueue(async()=>['new scope'],()=>{});
  assert.deepEqual(await fresh.request(),['new scope']);fresh.stop();
});

test('timeout frees the queue, reports failure and allows a fresh read',async()=>{
  let calls=0,failures=0,signal;
  const q=createInboxReadQueue(s=>{calls++;if(calls===1){signal=s;return new Promise(()=>{});}return Promise.resolve('recovered');},()=>failures++,15);
  const a=q.request(),b=q.request();
  assert.equal(await a,null);assert.equal(signal.aborted,true);
  assert.equal(await b,'recovered');assert.equal(failures,1);q.stop();
});

test('rejected read and explicit null preserve caller failure contract',async()=>{
  let n=0,failures=0;
  const q=createInboxReadQueue(async()=>{if(++n===1)throw Error('network');return null;},()=>failures++);
  assert.equal(await q.request(),null);assert.equal(await q.request(),null);
  assert.equal(failures,1);q.stop();
});

test('Inbox read scope uses abort for all six query paths; writers keep fresh load contract',()=>{
  const s=readFileSync(new URL('../../src/pages/ContatosInbox.tsx',import.meta.url),'utf8');
  const from=s.indexOf('const readInbox = useCallback('),to=s.indexOf('const inboxQueueRef',from);
  const raw=s.slice(from,to);
  assert.equal((raw.match(/\.abortSignal\(signal\)/g)||[]).length,6);
  assert.match(raw,/if \(signal.aborted\) return null;\s*setItems\(merged\)/);
  assert.match(raw,/activeUserId, isLinked\]/);
  assert.match(s,/useLayoutEffect\(\(\) => \{\s*const queue = createInboxReadQueue/);
  assert.match(s,/queue.stop\(\)/);
  assert.match(s,/session\?\.read === readInbox \? session.queue.request\(\) : Promise.resolve\(null\)/);
  assert.match(s,/const refreshedItems = await load\(\)/);
  assert.match(s,/refreshedItems !== undefined \? refreshedItems : await load\(\)/);
  assert.match(s,/applyCanonicalAttendanceResult/);
  assert.match(s,/\.channel\('crm-inbox-realtime'\)/);
});
