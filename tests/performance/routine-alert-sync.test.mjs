import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { selectDueRoutineBlocks, startRoutineAlertSync, ROUTINE_CLOCK_MS, ROUTINE_RECONCILE_MS } from '../../src/lib/routineAlertSync.ts';

const day='2026-12-02';
const date=time=>new Date(day+'T'+time);
const row=(id,extra={})=>({id,planned_start:'14:00',alert_offset_minutes:0,assigned_user_id:null,...extra});
const settle=async()=>{ for(let i=0;i<8;i++) await Promise.resolve(); };

test('due clock preserves HH:mm and HH:mm:ss, offset, snooze, identity, dismissal',()=>{
  const rows=[row('normal'),row('seconds',{planned_start:'14:00:30'}),row('early',{alert_offset_minutes:10}),row('other',{assigned_user_id:'other'}),row('mine',{assigned_user_id:'me'}),row('snoozed',{snooze_until:date('14:10:00').toISOString()}),row('dismissed'),row('invalid',{planned_start:null})];
  const select=(time,user='me')=>selectDueRoutineBlocks(rows,day,date(time),user,{'dismissed:14:00':'yes'}).map(x=>x.id);
  assert.deepEqual(select('13:49:59'),[]);
  assert.deepEqual(select('13:50:00'),['early']);
  assert.deepEqual(select('14:00:00'),['normal','early','mine']);
  assert.deepEqual(select('14:10:00'),['normal','seconds','early','mine','snoozed']);
  assert.ok(!select('14:10:00',null).includes('mine'));
});

function harness(t,loadImpl=async()=>[row('a')]){
  t.mock.timers.enable({apis:['setInterval','setTimeout','Date'],now:0});
  let currentDay=day, changed, health, removed=0;
  const reads=[], snapshots=[];
  const sync=startRoutineAlertSync({
    day:()=>currentDay,
    load:(d,signal)=>{reads.push({d,signal});return loadImpl(d,signal);},
    evaluate:(rows,d)=>snapshots.push({rows:[...rows],d}),
    subscribe:(c,h)=>{changed=c;health=h;return()=>removed++;}
  });
  t.after(()=>sync.stop());
  return {sync,reads,snapshots,changed:()=>changed(),health:v=>health(v),day:v=>currentDay=v,removed:()=>removed,
    tick:async(ms)=>{t.mock.timers.tick(ms);await settle();}};
}
test('healthy realtime keeps 20s local clock but reads every five minutes',async t=>{
  const h=harness(t);await settle();
  h.health(true);await settle();
  const start=h.reads.length, evals=h.snapshots.length;
  for(let i=0;i<14;i++) await h.tick(ROUTINE_CLOCK_MS);
  assert.equal(h.reads.length,start);
  assert.ok(h.snapshots.length>=evals+14);
  await h.tick(ROUTINE_CLOCK_MS);
  assert.equal(h.reads.length,start+1);
  assert.equal(ROUTINE_RECONCILE_MS,300000);
});
test('unhealthy realtime or failed read restores 20-second fallback',async t=>{
  let fail=false;
  const h=harness(t,async()=>{if(fail)throw Error('offline');return [row('a')];});
  await settle();h.health(true);await settle();
  let base=h.reads.length;
  h.health(false);await h.tick(ROUTINE_CLOCK_MS);assert.equal(h.reads.length,base+1);
  fail=true;h.health(true);await settle();base=h.reads.length;
  await h.tick(ROUTINE_CLOCK_MS);assert.equal(h.reads.length,base+1);
});
test('change, return and online trigger reconciliation; adjacent wake events coalesce',async t=>{
  const h=harness(t);await settle();h.health(true);await settle();
  let base=h.reads.length;h.changed();await settle();assert.equal(h.reads.length,base+1);
  base=h.reads.length;h.sync.wake();h.sync.wake();await settle();assert.equal(h.reads.length,base+1);
});
test('new day clears previous snapshot and fetches new date',async t=>{
  const h=harness(t,async d=>[row(d)]);await settle();h.health(true);await settle();
  h.day('2026-12-03');await h.tick(ROUTINE_CLOCK_MS);
  assert.equal(h.reads.at(-1).d,'2026-12-03');
  assert.equal(h.snapshots.at(-1).rows[0].id,'2026-12-03');
});
test('successful local mutation cannot be undone by older in-flight response',async t=>{
  let complete, n=0;
  const h=harness(t,()=>++n===2?new Promise(r=>complete=r):Promise.resolve(n===1?[row('a')]:[]));
  await settle();h.changed();
  h.sync.reconcileMutation(rows=>rows.filter(x=>x.id!=='a'));
  assert.deepEqual(h.snapshots.at(-1).rows,[]);
  const checkpoint=h.snapshots.length;
  complete([row('a')]);await settle();
  assert.ok(h.snapshots.slice(checkpoint).every(x=>x.rows.length===0));
  assert.equal(h.reads.length,3);
});
test('cleanup aborts in-flight reads and prevents post-unmount alerts',async t=>{
  let done;
  const h=harness(t,()=>new Promise(r=>done=r));
  h.sync.stop();
  assert.equal(h.reads[0].signal.aborted,true);assert.equal(h.removed(),1);
  done([row('a')]);await settle();
  h.changed();await h.tick(ROUTINE_CLOCK_MS);
  assert.equal(h.reads.length,1);assert.equal(h.snapshots.length,0);
});
test('component retains routine writer and sound contracts, no extra interval network polling',()=>{
  const s=readFileSync(new URL('../../src/components/routine/RoutineAlertOverlay.tsx',import.meta.url),'utf8');
  assert.match(s,/startRoutineAlertSync<PendingBlock>/);
  assert.match(s,/\.abortSignal\(signal\)/);
  assert.match(s,/status === 'SUBSCRIBED'/);
  assert.match(s,/visibilitychange/);
  assert.match(s,/getNextRecurrence\(block.date/);
  assert.match(s,/snooze_until: until/);
  assert.match(s,/playBeep\(\)/);
  assert.match(s,/pendingOwnerRef.current !== activeUserId/);
  assert.doesNotMatch(s,/setInterval\(fetchPending/);
});
