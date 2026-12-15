import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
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

test('Inbox read scope uses abort for all eight query paths; writers keep fresh load contract',()=>{
  const s=readFileSync(new URL('../../src/pages/ContatosInbox.tsx',import.meta.url),'utf8');
  const from=s.indexOf('const readInbox = useCallback('),to=s.indexOf('const inboxQueueRef',from);
  const raw=s.slice(from,to);
  assert.equal((raw.match(/\.abortSignal\(signal\)/g)||[]).length,8);
  assert.match(raw,/excludedCandidates\.slice\(offset, offset \+ 8\)/);
  assert.match(raw,/\.eq\('conversation_id', item\.conversation_id\)\.eq\('direction', 'inbound'\)[\s\S]*?\.limit\(51\)\.abortSignal\(signal\)/);
  assert.match(raw,/\.in\('contact_id',batch\)[\s\S]*?\.range\(offset,offset\+499\)\.abortSignal\(signal\)/);
  assert.match(raw,/scopedContactIds \? await readScopedConversations\(scopedContactIds\) : await conversationQuery\(\)/);
  assert.match(raw,/if\(signal.aborted\)return \{data:rows,error:null\}/);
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

test('history projection keeps result selection, null and boolean semantics, and existing query scope',()=>{
  const s=readFileSync(new URL('../../src/pages/ContatosInbox.tsx',import.meta.url),'utf8');
  assert.ok(s.includes("contact_id,interaction_date,event_code,result_code:event_metadata->result_code,handoff_required:event_metadata->handoff_required,order_id:event_metadata->order_id"));
  const read=s.slice(s.indexOf('const { data: resultHistory }'),s.indexOf('const { data: reviewedHistory }'));
  assert.match(read,/\.in\('contact_id', ids\)/);
  assert.match(read,/\.not\('event_metadata->>result_code', 'is', null\)/);
  assert.match(read,/\.order\('interaction_date', \{ ascending: false \}\)/);
  assert.match(read,/\.limit\(2000\)\.abortSignal\(signal\)/);
  assert.doesNotMatch(read,/\.neq\('event_code'/);
  const start=s.indexOf('      for (const row of resultHistory || []) {');
  const end=s.indexOf('\n      }',start)+8;
  assert.ok(start>=0 && end>start);
  // Execute the real mapping loop for projected rows. Compare to the same
  // legacy loop with the original metadata object, using identical order.
  const loop=s.slice(start,end);
  const legacy=loop.replace('const metadata = row as { result_code?: string; handoff_required?: boolean; order_id?: string };','const metadata = row.event_metadata as { result_code?: string; handoff_required?: boolean; order_id?: string } | null;');
  assert.notEqual(loop,legacy);
  const evaluate=(src,rows)=>{
    const names=['lastResultByContact','lastResultCodeByContact','lastHandoffByContact','lastResultOrderIdByContact'];
    const js=ts.transpileModule(names.map(n=>'const '+n+' = new Map();').join('\n')+'\n'+src+'\nreturn ['+names.join(',')+'].map(m=>Array.from(m.entries()));',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
    return new Function('resultHistory',js)(rows);
  };
  const rows=[
    {contact_id:'a',interaction_date:'2026-12-02',event_code:'stage_changed',event_metadata:{result_code:'ignore',handoff_required:true,order_id:'ignore'}},
    {contact_id:'a',interaction_date:'2026-12-01',event_code:'result',event_metadata:{result_code:'first',handoff_required:false,order_id:'order-a',extra:'discard'}},
    {contact_id:'a',interaction_date:'2026-11-30',event_code:'result',event_metadata:{result_code:'older',handoff_required:true}},
    {contact_id:'b',interaction_date:'2026-11-29',event_code:'result',event_metadata:{result_code:'second',handoff_required:null,order_id:'  '}},
    {contact_id:'c',interaction_date:null,event_code:'result',event_metadata:{result_code:'third',handoff_required:true}},
    {contact_id:'c',interaction_date:'2026-11-28',event_code:'result',event_metadata:{result_code:'fallback',order_id:'order-c'}},
    {contact_id:'d',interaction_date:'2026-11-27',event_code:'result',event_metadata:{result_code:'fourth',handoff_required:'false',order_id:7}},
    {contact_id:null,interaction_date:'2026-11-26',event_code:'result',event_metadata:{result_code:'ignore'}},
  ];
  const projected=rows.map(({event_metadata:m,...row})=>({...row,result_code:m.result_code??null,handoff_required:m.handoff_required??null,order_id:m.order_id??null}));
  assert.deepEqual(evaluate(loop,projected),evaluate(legacy,rows));
});
