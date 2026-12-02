import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source=readFileSync(new URL('../../src/components/NodeConnectionsOverlay.tsx',import.meta.url),'utf8');
const start=source.indexOf('  const connectionsActive = linesMode !== "off";');
const end=source.indexOf('  }, [connectionsActive]);',start);
assert.ok(start>=0 && end>start);
const effect=ts.transpileModule(source.slice(start,end)+'  }, [connectionsActive]);',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const run=new Function('linesMode','useEffect','supabase','document','setNodes','setTasks','setNodePositions','setHoveredNodeId', 'let connectionsChannelSequence=0;\n'+effect);
const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};

function harness(mode,hold=false){
  const reads=[], channels=[], states=[], listeners=new Map();
  let cleanup, deps, removed=0, statusCallback;
  const supabase={
    from(table){
      const q={select(){return q;},eq(){return q;},abortSignal(signal){
        let resolve;
        const result=hold?new Promise(r=>{resolve=r;}):Promise.resolve({data:[{id:table}],error:null});
        reads.push({table,signal,resolve});
        return result;
      }};
      return q;
    },
    channel(name){
      const events=[];
      const c={name,events,on(_kind,filter,fn){events.push({filter,fn});return c;},subscribe(fn){statusCallback=fn;return c;}};
      channels.push(c);return c;
    },
    removeChannel(){removed++;return Promise.resolve();}
  };
  const doc={hidden:false,addEventListener(k,fn){listeners.set(k,fn);},removeEventListener(k){listeners.delete(k);}};
  run(mode,(fn,d)=>{deps=d;cleanup=fn();},supabase,doc,v=>states.push(['nodes',v]),v=>states.push(['tasks',v]),()=>{},()=>{});
  return {reads,channels,states,listeners,deps,doc,stop:()=>cleanup?.(),removed:()=>removed,status:v=>statusCallback?.(v),event:()=>channels[0].events[0].fn()};
}

test('off mode opens neither queries nor channels',()=>{
  const h=harness('off');
  assert.equal(h.reads.length,0);
  assert.equal(h.channels.length,0);
  assert.equal(h.listeners.size,0);
  assert.deepEqual(h.deps,[false]);
});
test('all three active modes use one channel for two existing tables',async()=>{
  for(const mode of ['resumo','detalhe','ceo']){
    const h=harness(mode);await settle();
    assert.deepEqual(h.deps,[true]);
    assert.equal(h.reads.length,2);
    assert.equal(h.channels.length,1);
    assert.deepEqual(h.channels[0].events.map(e=>e.filter.table),['nodes','tasks']);
    assert.equal(h.states.length,2);
    h.stop();assert.equal(h.removed(),1);assert.equal(h.listeners.size,0);
  }
});
test('bursts of events coalesce during an in-flight fetch',async()=>{
  const h=harness('resumo',true);
  h.event();h.event();h.status('SUBSCRIBED');
  assert.equal(h.reads.length,2);
  for(const q of h.reads.slice(0,2))q.resolve({data:[],error:null});
  await settle();
  assert.equal(h.reads.length,4);
  h.stop();
  for(const q of h.reads.slice(2))q.resolve({data:[],error:null});
  await settle();
});
test('disable aborts both requests and ignores late data and events',async()=>{
  const h=harness('ceo',true);
  h.stop();
  assert.equal(h.removed(),1);
  assert.ok(h.reads.every(q=>q.signal.aborted));
  h.event();h.status('SUBSCRIBED');
  for(const q of h.reads)q.resolve({data:[{id:'late'}],error:null});
  await settle();
  assert.equal(h.states.length,0);
  assert.equal(h.reads.length,2);
});
test('visible return and reconnect refresh active data, not hidden return',async()=>{
  const h=harness('detalhe');await settle();
  h.doc.hidden=true;h.listeners.get('visibilitychange')();await settle();
  assert.equal(h.reads.length,2);
  h.doc.hidden=false;h.listeners.get('visibilitychange')();await settle();
  assert.equal(h.reads.length,4);
  h.status('SUBSCRIBED');await settle();assert.equal(h.reads.length,6);
  h.stop();
});
test('existing visual modes and query shapes remain intact',()=>{
  assert.match(source,/linesMode === "off" \|\| nodes.length === 0/);
  assert.match(source,/linesMode !== "resumo" && linesMode !== "ceo"/);
  assert.match(source,/select\("id, node_id, dependency_id, status"\)/);
  assert.match(source,/select\("\*"\).eq\("is_visible", true\)/);
});
