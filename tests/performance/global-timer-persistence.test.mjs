import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { remainingAt, buildGlobalTimerSnapshot, restoreGlobalTimerSnapshot, createGlobalTimerWriter } from '../../src/lib/globalTimerPersistence.ts';

const now=Date.parse('2026-12-02T15:00:00Z');
test('start persists a recoverable deadline without periodic writes',()=>{
  const deadline=now+3600_000;
  const snapshot=buildGlobalTimerSnapshot('running',3600,deadline,now);
  const recovered=restoreGlobalTimerSnapshot(snapshot,now+123_456);
  assert.equal(recovered.endsAt,deadline);
  assert.equal(recovered.remaining,3477);
  assert.equal(recovered.status,'running');
});
test('rounded running seconds preserve the exact deadline',()=>{
  const deadline=now+9_750;
  const snapshot=buildGlobalTimerSnapshot('running',999,deadline,now);
  assert.equal(snapshot.remaining_seconds,10);
  assert.equal(Date.parse(snapshot.last_update)+snapshot.remaining_seconds*1000,deadline);
  assert.equal(restoreGlobalTimerSnapshot(snapshot,now+5000).endsAt,deadline);
});
test('pause, stop, configuration and reset do not subtract elapsed time',()=>{
  for(const [status,seconds] of [['paused',45],['stopped',45],['stopped',0],['stopped',120]]){
    const snapshot=buildGlobalTimerSnapshot(status,seconds,null,now);
    const recovered=restoreGlobalTimerSnapshot(snapshot,now+120_000);
    assert.equal(recovered.status,status);
    assert.equal(recovered.remaining,seconds);
    assert.equal(recovered.endsAt,null);
  }
});
test('resume constructs a new deadline and suspended clock reaches zero',()=>{
  const resume=now+600_000;
  const deadline=resume+45_000;
  const snapshot=buildGlobalTimerSnapshot('running',45,deadline,resume);
  assert.equal(remainingAt(deadline,resume+900_000),0);
  assert.deepEqual(restoreGlobalTimerSnapshot(snapshot,resume+900_000),{status:'stopped',remaining:0,endsAt:null,expired:true});
  assert.equal(buildGlobalTimerSnapshot('running',45,deadline,resume+900_000).status,'stopped');
});
test('invalid or missing legacy timestamp has a recoverable local anchor',()=>{
  const recovered=restoreGlobalTimerSnapshot({status:'running',remaining_seconds:10,last_update:null},now);
  assert.equal(recovered.endsAt,now+10_000);
  assert.equal(recovered.status,'running');
});
test('serial writer preserves transitions even when the first is slow or fails',async()=>{
  const seen=[];let reject;
  const writer=createGlobalTimerWriter(async value=>{
    seen.push(value);
    if(value==='start') await new Promise((_,r)=>{reject=r;});
  });
  const start=writer.enqueue('start');
  const pause=writer.enqueue('pause');
  const resume=writer.enqueue('resume');
  await Promise.resolve();
  assert.deepEqual(seen,['start']);
  reject(Error('network'));
  await assert.rejects(start,/network/);
  await Promise.all([pause,resume]);
  assert.deepEqual(seen,['start','pause','resume']);
});
test('writer cleanup prevents queued writes after scope ends',async()=>{
  let done;const seen=[];
  const writer=createGlobalTimerWriter(async value=>{seen.push(value);await new Promise(r=>{done=r;});});
  const a=writer.enqueue('start');const b=writer.enqueue('pause');
  await Promise.resolve();writer.stop();done();await Promise.all([a,b]);
  assert.deepEqual(seen,['start']);
});
test('footer keeps local clock, initial read and incoming subscription, without periodic writer',()=>{
  const s=readFileSync(new URL('../../src/components/GlobalFooterBar.tsx',import.meta.url),'utf8');
  assert.match(s,/setInterval\(tick, 250\)/);
  assert.doesNotMatch(s,/saveInterval|saveTimerState\(\)/);
  assert.match(s,/void loadTimerState\(\(\) => active\)/);
  assert.match(s,/channel\('timer-state-sync'\)/);
  assert.match(s,/visibilitychange/);
  assert.match(s,/transitionTimer\('stopped', 0, null\)/);
  assert.match(s,/transitionTimer\("running", seconds, Date.now\(\) \+ seconds \* 1000\)/);
  assert.match(s,/transitionTimer\("paused", left, null\)/);
  assert.match(s,/transitionTimer\("stopped", left, null\)/);
  assert.match(s,/transitionTimer\("stopped", totalSeconds, null\)/);
  assert.match(s,/transitionTimer\("stopped", 0, null\)/);
  assert.match(s,/request.eq\("last_update", expectedLastUpdate\)/);
  assert.match(s,/Timer não sincronizado/);
});
