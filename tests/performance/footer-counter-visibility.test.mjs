import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const s=readFileSync(new URL('../../src/components/GlobalFooterBar.tsx',import.meta.url),'utf8');
const start=s.indexOf('  const isDesktopCollapsed ='),end=s.indexOf('  const statusCounts = {',start);
assert.ok(start>=0&&end>start);
const effect=ts.transpileModule(s.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const run=new Function('isMobile','footerHeight','footerHidden','showTaskBar','window','document','useEffect','supabase','setTasks','let taskCounterChannelSequence=0;\n'+effect);
const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
function harness({mobile=false,height=30,hidden=false,show=true,hold=false}={}){
 const reads=[],channels=[],states=[],listeners=new Map();let cleanup,deps,removed=0,status;
 const supabase={from(table){assert.equal(table,'tasks');const q={select(fields){assert.equal(fields,'id, status');return q;},order(){return q;},abortSignal(signal){let resolve;const promise=hold?new Promise(r=>resolve=r):Promise.resolve({data:[{id:'task',status:'pendente'}],error:null});reads.push({resolve,signal});return promise;}};return q;},channel(name){const c={name,on(_kind,filter,callback){c.event=callback;assert.equal(filter.table,'tasks');return c;},subscribe(fn){status=fn;return c;}};channels.push(c);return c;},removeChannel(){removed++;return Promise.resolve();}};
 const doc={hidden:false,addEventListener(k,fn){listeners.set(k,fn);},removeEventListener(k){listeners.delete(k);}};
 run(mobile,height,hidden,show,{matchMedia:()=>({matches:!mobile})},doc,(fn,d)=>{deps=d;cleanup=fn();},supabase,v=>states.push(v));
 return {reads,channels,states,doc,listeners,deps,stop:()=>cleanup?.(),removed:()=>removed,status:v=>status?.(v),event:()=>channels[0].event()};
}
test('hidden or disabled footer and zero-height desktop do not subscribe or query',()=>{
 for(const options of [{hidden:true},{height:0},{show:false},{mobile:true,hidden:true}]){
 const h=harness(options);assert.equal(h.reads.length,0);assert.equal(h.channels.length,0);assert.deepEqual(h.states,[[]]);assert.deepEqual(h.deps,[false]);}
});
test('visible desktop and mobile retain original counters including zero-height mobile',async()=>{
 for(const options of [{},{mobile:true,height:0}]){const h=harness(options);await settle();assert.equal(h.reads.length,1);assert.equal(h.channels.length,1);assert.equal(h.states[0][0].status,'pendente');h.stop();assert.equal(h.removed(),1);}
});
test('bursts are coalesced; cleanup aborts and ignores late replies',async()=>{
 const h=harness({hold:true});h.event();h.event();h.status('SUBSCRIBED');assert.equal(h.reads.length,1);
 h.reads[0].resolve({data:[],error:null});await settle();assert.equal(h.reads.length,2);
 h.stop();assert.equal(h.reads[1].signal.aborted,true);h.reads[1].resolve({data:[{id:'late'}],error:null});await settle();assert.deepEqual(h.states,[[]]);assert.equal(h.listeners.size,0);h.event();assert.equal(h.reads.length,2);
});
test('return to visible tab refreshes, hidden return does not',async()=>{
 const h=harness();await settle();h.doc.hidden=true;h.listeners.get('visibilitychange')();await settle();assert.equal(h.reads.length,1);h.doc.hidden=false;h.listeners.get('visibilitychange')();await settle();assert.equal(h.reads.length,2);h.stop();
});
test('render uses same collapsed condition and timer remains separate',()=>{
 assert.match(s,/if \(isDesktopCollapsed\)/);assert.match(s,/if \(footerHidden\)/);assert.match(s,/timer-state-sync/);assert.equal((s.match(/const isDesktopCollapsed =/g)||[]).length,1);
});
