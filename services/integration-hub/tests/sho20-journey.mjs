// Deterministic load model. Real round + microcycle admission. Simulated SQL,
// OAuth, Shopee and storage. No network, production identity or runtime flags.
import assert from 'node:assert/strict';
import {createD11RecurringRound} from '../src/shopee-d11-recurring-round.mjs';
import {createD11MicrocycleDriver} from '../src/shopee-d11-microcycles.mjs';
const uuid=i=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(i).padStart(12,'0');
async function run(volume,multiple,hints){
 let lookups=0,time=0,completed=0,ticks=0,turns=0,cursor=0,current,ship=0,tasks=0,recovered=0,waits=0;
 const now=()=>time,latencies=[],duration=[];
 const queues=Array.from({length:4},()=>[]);
 for(let i=0;i<volume;i++)queues[i%4].push({id:i,sn:'SIMULATED'+i,stage:0});
 const adapters={
  acquirePreflight:async accountId=>{
   time+=500;
   return {status:'acquired',channel_account_id:accountId,lease_id:uuid(++turns),policy_revision:1,
    expires_at:new Date(time+120000).toISOString(),work_budget_ms:48000,candidate_order_sn:current.sn};
  },
  finishPreflight:async(s,code)=>{
   time+=500;
   assert.equal(s.orderSn,current.sn);
   if(code==='d11_label_available')current.stage=4;
   return {status:'finished'};
  },
  readEffectScope:async({effect})=>{
   lookups++;
   time+=500;
   return effect===(current.stage===1?'ship':'label')?{status:'effect_scope',effect}:null;
  },
  tryFinishAvailable:async()=>{
   time+=500;
   if(current.stage===3&&current.delayed&&current.ready<=time){
    current.stage=4;recovered++;return {status:'finished'};
   }
   return {status:'refused'};
  }
 };
 const round=createD11RecurringRound({enabled:true,adapters,now,logDiagnostic:()=>{},
  getEnv:k=>k==='SHOPEE_D11_RECURRING_ENABLED'?'true':undefined,
  refresh:async()=>{time+=500;return {ok:true,code:'d11_oauth_current'}},
  preflight:async({accountId})=>{
   time+=3000;
   const p={ok:true,accountId,orderSn:current.sn,orderId:uuid(3),observationId:uuid(turns),
    effectAuthorized:false,effects:0,outcome:'pending'};
   if(!current.stage){
    current.start=time;current.stage=1;
    return {...p,ordersWritten:1,separationId:uuid(4),code:'d11_intake_written'};
   }
   return {...p,effectHint:hints?(current.stage===1?'ship':'label'):undefined,ordersWritten:0,code:'d11_preflight_verified_existing'};
  },
  makeShip:()=>async()=>{
   assert.equal(current.stage,1);current.stage=2;ship++;time+=3000;
   return {ok:true,effects:1,code:'ship_order_api_acknowledged_not_collected'};
  },
  makeLabel:()=>async()=>{
   time+=3000;
   if(current.stage===2){
    tasks++;current.stage=3;current.ready=time+60000;current.delayed=current.id%10===0;
    return {ok:true,effects:1,code:'document_task_created_check_later'};
   }
   assert.equal(current.stage,3);assert.ok(current.ready<=time);
   return {ok:true,effects:0,code:'label_attached',documentId:uuid(9)};
  }
 });
 const nextDiscovery=queues.map(()=>false);
 const once=async({deadline}={})=>{
  const k=cursor++%4,q=queues[k];
  if(nextDiscovery[k]){
   nextDiscovery[k]=false;time+=5000;
   return {ok:true,code:'d11_discovery_checkpointed',ordersWritten:0,effects:0,leaseReleased:true};
  }
  current=q[0];
  if(!current||current.ready>time){waits++;return {ok:true,code:'d11_no_admitted_account',effects:0,ordersWritten:0}}
  nextDiscovery[k]=true;
  const result=await round({accountId:uuid(k+1),deadline});
  assert.equal(result.ok,true,result.code);assert.equal(result.leaseReleased,true);
  if(current.stage===4){
   assert.equal(result.queueOutcome,'complete');latencies.push(time-current.start);q.shift();completed++;
  }
  return result;
 };
 const execute=multiple?createD11MicrocycleDriver({roundOnce:once,now}):once;
 while(completed<volume){
  assert.ok(ticks<volume*12);
  const start=time=ticks++*60000;
  await execute();
  duration.push(time-start);
 }
 assert.equal(ship,volume);assert.equal(tasks,volume);assert.equal(recovered,Math.ceil(volume/10));
 latencies.sort((a,b)=>a-b);
 const active=duration.reduce((sum,n)=>sum+n,0);
 return {volume,hints,lookups,mode:multiple?'two':'one',ticks,turns,ship,tasks,recovered,waits,elapsedMinutes:time/60000,
  latencySeconds:[.5,.95,.99].map(p=>latencies[Math.ceil(p*volume)-1]/1000),
  modeledRequestSecondsPerJourney:active/volume/1000};
}
for(const volume of [100,400,1000,2000]){
 for(const [multiple,hints] of [[false,false],[false,true],[true,true]])console.log(JSON.stringify(await run(volume,multiple,hints)));
}
