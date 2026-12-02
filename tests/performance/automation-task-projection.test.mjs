import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source=readFileSync(new URL('../../src/hooks/useAutomationRules.ts',import.meta.url),'utf8');
const start=source.indexOf('  const checkRules = useCallback(');
const end=source.indexOf('  // Create a new rule',start);
assert.ok(start>=0 && end>start);
const callback=ts.transpileModule(source.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const make=new Function('useCallback','fetchRules','supabase','setAlerts','setLoading','Date','console',callback+'\nreturn checkRules;');
const now=new Date('2026-12-02T12:00:00Z');
class FixedDate extends Date { constructor(...args){super(...(args.length?args:[now]));} }
const rule=(id,trigger_type,trigger_config={},is_active=true)=>({id,trigger_type,trigger_config,is_active,action_config:{}});
const rows=[
  {id:'hold',title:'Held',status:'pendente',on_hold:true,on_hold_created_at:'2026-11-26T12:00:00Z',due_date:null,updated_at:'2026-12-01T12:00:00Z',deleted_at:null},
  {id:'due',title:'Due',status:'pendente',on_hold:false,on_hold_created_at:null,due_date:'2026-12-03',updated_at:'2026-12-01T12:00:00Z',deleted_at:null},
  {id:'stale',title:'Stale',status:'andamento',on_hold:false,on_hold_created_at:null,due_date:null,updated_at:'2026-11-27T12:00:00Z',deleted_at:null},
  {id:'fresh',title:'Fresh',status:'andamento',on_hold:false,on_hold_created_at:null,due_date:'2026-12-08',updated_at:'2026-12-02T11:00:00Z',deleted_at:null},
  {id:'removed',title:'Removed',status:'andamento',on_hold:true,on_hold_created_at:'2026-11-01T12:00:00Z',due_date:'2026-12-03',updated_at:'2026-11-01T12:00:00Z',deleted_at:'2026-12-01T00:00:00Z'},
].map(row=>({...row,description:'not needed',node_id:'node',extra_payload:{large:'not needed'}}));
const rules=[rule('h','on_hold_days',{days:3}),rule('d','due_date_approaching',{days_before:1}),rule('s','stale_task',{days:2}),rule('inactive','on_hold_days',{days:1},false),rule('future','funnel_stage_changed')];

function harness({full=false,fail=false}={}){
  let columns, filter, selected, returnedAlerts;
  const loading=[];
  const supabase={from(table){
    assert.equal(table,'tasks');
    return {select(fields){columns=fields;return {is(field,value){
      filter=[field,value];
      selected=rows.filter(r=>r[field]===value).map(r=>full?r:Object.fromEntries(fields.split(',').map(k=>[k,r[k]])));
      return Promise.resolve(fail?{data:null,error:new Error('read failed')}:{data:selected,error:null});
    }};}};
  }};
  const check=make(fn=>fn,async()=>rules,supabase,a=>{returnedAlerts=a;},x=>loading.push(x),FixedDate,{error(){}});
  return {check,read:()=>({columns,filter,selected,returnedAlerts,loading})};
}

test('actual callback projects seven fields and preserves deleted filter',async()=>{
  const h=harness();await h.check();const r=h.read();
  assert.deepEqual(r.columns.split(','),['id','title','status','on_hold','on_hold_created_at','due_date','updated_at']);
  assert.deepEqual(r.filter,['deleted_at',null]);
  assert.equal(r.selected.length,4);
  assert.ok(r.selected.every(row=>!('description' in row)&&!('node_id' in row)));
});
test('alert result matches full-row evaluation for every supported active rule',async()=>{
  const narrow=harness(),full=harness({full:true});
  const a=await narrow.check(),b=await full.check();
  assert.deepEqual(a,b);
  assert.deepEqual(a.map(x=>x.id),['h-hold','d-due','s-stale']);
  assert.deepEqual(narrow.read().returnedAlerts,a);
  assert.deepEqual(narrow.read().loading,[true,false]);
});
test('failed task read does not replace existing alerts or leave loading active',async()=>{
  const h=harness({fail:true});
  assert.deepEqual(await h.check(),[]);
  assert.equal(h.read().returnedAlerts,undefined);
  assert.deepEqual(h.read().loading,[true,false]);
});
