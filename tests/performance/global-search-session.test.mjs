import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isGlobalSearchActive, startGlobalSearchSession } from '../../src/lib/globalSearchSession.ts';

const settle = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((a,b) => { resolve=a; reject=b; });
  return { promise, resolve, reject };
};

test('idle, closed, one character and hidden mobile never activate search', () => {
  for (const args of [[false,false,'abc'],[false,true,''],[false,true,'a'],[true,true,'abc']]) {
    assert.equal(isGlobalSearchActive(...args), false);
  }
  assert.equal(isGlobalSearchActive(false,true,'ab'), true);
});

test('active session loads once; changes coalesce; cleanup unsubscribes and aborts', async () => {
  const calls=[], states=[];
  let event, removed=0;
  const stop = startGlobalSearchSession({
    load(signal) { const d=deferred(); calls.push({...d, signal}); return d.promise; },
    subscribe(refresh) { event=refresh; return () => { removed++; }; },
    onState(state) { states.push(state); }
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(states, [{status:'loading'}]);
  event(); event(); event();
  assert.equal(calls.length, 1);
  calls[0].resolve({nodes:['n'],tasks:['t']});
  await settle();
  assert.equal(calls.length, 2);
  assert.deepEqual(states.at(-1), {status:'ready',data:{nodes:['n'],tasks:['t']}});
  stop();
  assert.equal(removed, 1);
  assert.equal(calls[1].signal.aborted, true);
  calls[1].resolve({nodes:['stale'],tasks:[]});
  await settle();
  event();
  assert.equal(calls.length, 2);
  assert.equal(states.length, 2);
});

test('reopening initiates a fresh session and ignores results from closed search', async () => {
  const states=[], old=deferred(), next=deferred();
  const subscribe=()=>()=>{};
  const stop=startGlobalSearchSession({load:()=>old.promise,subscribe,onState:s=>states.push(s)});
  stop();
  const stopNext=startGlobalSearchSession({load:()=>next.promise,subscribe,onState:s=>states.push(s)});
  next.resolve('current'); old.resolve('old');
  await settle();
  assert.deepEqual(states,[{status:'loading'},{status:'loading'},{status:'ready',data:'current'}]);
  stopNext();
});

test('failure is explicit; subsequent refresh can recover', async () => {
  const states=[]; let event, n=0;
  const stop=startGlobalSearchSession({
    load:async()=>{if (++n===1) throw Error('offline'); return 'recovered';},
    subscribe:r=>{event=r;return()=>{};},onState:s=>states.push(s)
  });
  await settle();
  assert.equal(states.at(-1).status,'error');
  event(); await settle();
  assert.deepEqual(states.at(-1),{status:'ready',data:'recovered'});
  stop();
});

test('hung fetch times out and aborts without perpetual loading', async () => {
  let signal; const states=[];
  const stop=startGlobalSearchSession({
    load:s=>{signal=s;return new Promise(()=>{});},subscribe:()=>()=>{},
    onState:s=>states.push(s),timeoutMs:10
  });
  await new Promise(resolve=>setTimeout(resolve,40));
  assert.equal(signal.aborted,true);
  assert.equal(states.at(-1).status,'error');
  stop();
});

test('component gates network lifecycle and preserves search contracts', () => {
  const source=readFileSync(new URL('../../src/components/GlobalSearchBar.tsx',import.meta.url),'utf8');
  assert.match(source,/const searchActive = isGlobalSearchActive\(isMobile, isOpen, query\)/);
  assert.match(source,/if \(!searchActive\)[\s\S]*?return;[\s\S]*?return startGlobalSearchSession/);
  assert.equal((source.match(/\.channel\(`global-search-active-\$\{\+\+searchChannelSequence\}`\)/g)||[]).length,1);
  assert.match(source,/if \(status === "SUBSCRIBED"\) refresh\(\)/);
  assert.equal((source.match(/\.abortSignal\(signal\)/g)||[]).length,2);
  assert.match(source,/removeChannel\(channel\)/);
  assert.match(source,/matchesQuery\(queryTokens, task.title, task.description\)/);
  assert.match(source,/matchesQuery\(queryTokens, node.title\)/);
  assert.match(source,/nodeIsVisible \|\| showHidden/);
  assert.match(source,/e.key === "\/"/);
  assert.match(source,/e.key === "Escape"/);
  assert.match(source,/getCrmRouteBlockReason\(\)/);
  assert.match(source,/openTasks=true&taskId=/);
  assert.match(source,/if \(isMobile\) return null/);
  assert.match(source,/Tentar novamente/);
});
