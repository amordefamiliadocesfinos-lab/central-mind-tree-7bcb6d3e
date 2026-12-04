// S2 isolated contract test: actual browser-side writer, synthetic in-memory adapter.
import {build} from 'esbuild';
import {resolve} from 'node:path';
const mock = `
export let tasks=[];
export let contacts=[];
export let mutations=[];
let race=false;
let zeroUpdate=false;
export function reset(rows=[],options={}) {
 tasks=rows.map(row=>({...row}));contacts=[{id:'a',next_action_text:options.recordedTitle??null,next_action_date:null,next_contact_date:null,commercial_opt_out:false,funnel_status:'negociacao'}];mutations=[];
 race=!!options.race;zeroUpdate=!!options.zeroUpdate;
}
class Query {
 constructor(table){this.table=table;this.filters=[];this.kind='select';this.payload=null;this.single=false;}
 select(){return this;}
 eq(k,v){this.filters.push(row=>row[k]===v);return this;}
 is(k,v){this.filters.push(row=>(row[k]??null)===v);return this;}
 in(k,v){this.filters.push(row=>v.includes(row[k]));return this;}
 order(){return this;}
 update(payload){this.kind='update';this.payload=payload;return this;}
 insert(payload){this.kind='insert';this.payload=payload;return this;}
 maybeSingle(){this.single=true;return this.execute();}
 then(ok,fail){return this.execute().then(ok,fail);}
 async execute(){
  const list=this.table==='tasks'?tasks:this.table==='contacts'?contacts:null;
  if(!list){if(this.table==='service_conversations'||this.table==='contact_history')return {data:null,error:null};throw Error('Unexpected synthetic table '+this.table);}
  const matching=list.filter(row=>this.filters.every(f=>f(row)));
  if(this.kind==='select')return {data:this.single?(matching.length===1?{...matching[0]}:null):matching.map(row=>({...row})),error:null};
  mutations.push({table:this.table,kind:this.kind,payload:this.payload});
  if(this.kind==='insert'){
   if(this.table==='tasks'&&race){race=false;tasks.push({...this.payload,id:'concurrent',assigned_to:'prior',deleted_at:null});return {data:null,error:{code:'23505'}};}
   const row={id:'new-task',assigned_to:null,deleted_at:null,...this.payload};list.push(row);return {data:null,error:null};
  }
  if(this.table==='tasks'&&zeroUpdate){zeroUpdate=false;return {data:null,error:null};}
  for(const row of matching)Object.assign(row,this.payload);
  return {data:this.single?(matching.length===1?{...matching[0]}:null):null,error:null};
 }
}
export const supabase={from(table){return new Query(table);}};
`;
const entry=`
import assert from 'node:assert/strict';
import {setCrmNextAction,syncCrmNextActionTask} from './src/lib/crm/nextAction.ts';
import {hasConfirmedCrmTask} from './src/lib/crm/attendanceCommandSafety.ts';
import {tasks,mutations,reset} from 's2fixture:client';
const dueAt='2026-12-05T14:30:00Z';
const input={title:'Retomar contato',dueAt};
const row={id:'official',contact_id:'a',source:'crm_next_action',status:'andamento',title:'Retomar contato',scheduled_date:'2026-12-05',scheduled_time:'14:30:00',assigned_to:'user-a',deleted_at:null};
reset();
await setCrmNextAction({contactId:'a',...input,assignedTo:'user-a'});
assert.equal(tasks.length,1);assert.equal(tasks[0].assigned_to,'user-a');
console.log('PASS S2_WRITER_FORWARD_ASSIGNEE');
await syncCrmNextActionTask('a',input);
assert.equal(tasks.length,1);assert.equal(tasks[0].assigned_to,'user-a');
assert.ok(!Object.hasOwn(mutations.at(-1).payload,'assigned_to'));
console.log('PASS S2_WRITER_OMISSION_PRESERVES');
reset([row]);
await syncCrmNextActionTask('a',{...input,assignedTo:'user-b',expectedTaskId:'official'});
assert.equal(tasks[0].id,'official');assert.equal(tasks[0].status,'andamento');assert.equal(tasks[0].assigned_to,'user-b');
console.log('PASS S2_REVIEW_SAME_TASK_AND_STATUS');
await syncCrmNextActionTask('a',{...input,assignedTo:null,expectedTaskId:'official'});
assert.equal(tasks[0].assigned_to,null);
const exp={contactId:'a',source:'crm_next_action',title:tasks[0].title,day:tasks[0].scheduled_date,time:tasks[0].scheduled_time.slice(0,5),taskId:'official',assignedTo:null};
assert.equal(hasConfirmedCrmTask(exp,tasks),true);
assert.equal(hasConfirmedCrmTask({...exp,assignedTo:'different'},tasks),false);
assert.equal(hasConfirmedCrmTask({...exp,taskId:'other'},tasks),false);
console.log('PASS S2_EXPLICIT_CLEAR_AND_READBACK');
reset();
await assert.rejects(syncCrmNextActionTask('a',{...input,expectedTaskId:'official'}),/não está mais ativa/);
assert.equal(tasks.length,0);assert.equal(mutations.length,0);
console.log('PASS S2_NO_REPLACEMENT_AFTER_DISAPPEARANCE');
reset([row,{...row,id:'duplicate'}]);
await assert.rejects(syncCrmNextActionTask('a',input),/Reconciliação/);
assert.equal(mutations.length,0);
console.log('PASS S2_DUPLICATE_RECONCILE');
reset([],{race:true});
await syncCrmNextActionTask('a',{...input,assignedTo:'user-b'});
assert.equal(tasks.length,1);assert.equal(tasks[0].id,'concurrent');assert.equal(tasks[0].assigned_to,'user-b');
console.log('PASS S2_UNIQUE_RACE_FALLBACK');
reset([row],{zeroUpdate:true});
await assert.rejects(syncCrmNextActionTask('a',{...input,expectedTaskId:'official',assignedTo:'user-b'}),/Efeito a conferir/);
assert.equal(tasks[0].assigned_to,'user-a');
console.log('PASS S2_ZERO_ROW_NOT_SUCCESS');
const futureDue=new Date(Date.now()+86400000*5).toISOString();
const materialize={contactId:'a',title:'Retomar contato',dueAt:futureDue,expectedTaskId:null,expectedContactTitle:'Retomar contato',expectedContactStage:'negociacao'};
reset([],{recordedTitle:'Retomar contato'});
await setCrmNextAction(materialize);
assert.equal(tasks.length,1);assert.equal(tasks[0].assigned_to,null);
console.log('PASS S2_MATERIALIZE_RECORDED_INTENT');
reset([],{recordedTitle:'Outro título'});
await assert.rejects(setCrmNextAction(materialize),/não está mais válida/);assert.equal(mutations.length,0);
console.log('PASS S2_REFUSE_CHANGED_INTENT');
reset([row],{recordedTitle:'Retomar contato'});
await assert.rejects(setCrmNextAction(materialize),/Já existe obrigação/);assert.equal(mutations.length,0);
console.log('PASS S2_REFUSE_EXISTING_TASK');
reset([],{race:true,recordedTitle:'Retomar contato'});
await assert.rejects(setCrmNextAction({...materialize,assignedTo:'user-b'}));assert.equal(tasks.length,1);assert.equal(tasks[0].assigned_to,'prior');
console.log('PASS S2_NO_OVERWRITE_CONCURRENT_TASK');
`;
const result=await build({stdin:{contents:entry,resolveDir:process.cwd(),sourcefile:'crm15-s2-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'isolated-s2-adapter',setup(b){
 b.onResolve({filter:/^(s2fixture:client|@\/integrations\/supabase\/client)$/},()=>({path:'client',namespace:'s2fixture'}));
 b.onResolve({filter:/^\.\/liveContext$/},()=>({path:'liveContext',namespace:'s2fixture'}));
 b.onLoad({filter:/./,namespace:'s2fixture'},args=>({contents:args.path==='client'?mock:'export function refreshCrmLiveContext(){}',loader:'js'}));
}}]});
await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
