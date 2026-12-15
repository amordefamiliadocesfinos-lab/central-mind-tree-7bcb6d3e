// Local-only integration: canonical D11/U03 and Push migrations, real local JWT.
import assert from 'node:assert/strict';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {makePushSelectionHintCandidate} from '../../services/integration-hub/src/shopee-push-selection-hint-candidate.mjs';
import {makeDirectedReadCandidate} from '../../services/integration-hub/src/shopee-push-directed-read-candidate.mjs';
import {pushTaskIdentity} from '../../services/integration-hub/src/shopee-push-dispatch-candidate.mjs';
const {API_URL:api,ANON_KEY:anon,SERVICE_ROLE_KEY:service,DB_URL:db}=process.env;
assert.equal(api,'http://127.0.0.1:54321');
assert.match(db??'',/^postgresql:\/\/postgres:[^@]+@127\.0\.0\.1:54322\/postgres$/);
assert.ok(anon&&service&&!process.env.SUPABASE_URL&&!process.env.SUPABASE_ACCESS_TOKEN);
const account='d26c7a30-aa4a-4441-8012-600d70453689',other='f81cb160-badf-4382-863e-b8fd78bdfe7a',shop=1357031949,partner=2047685;
const psqlArgs=[db,'-X','-q','-A','-t','-v','ON_ERROR_STOP=1'];
function sql(s){const x=spawnSync('psql',psqlArgs,{input:s,encoding:'utf8',timeout:10000});if(x.status!==0)throw Error('G654 local SQL failed: '+x.stderr.slice(0,500));return x.stdout.trim();}
const json=s=>JSON.parse(sql(s)||'null');
const lit=s=>"'"+String(s).replaceAll("'","''")+"'";
const fn=(name,...args)=>'SELECT coalesce(to_jsonb(shopee_push_private.'+name+'('+args.map(x=>typeof x==='number'?String(x):lit(x)).join(',')+')),'+"'null'::jsonb);";
function concurrent(s){return new Promise((resolve,reject)=>{const p=spawn('psql',psqlArgs);let o='';p.stdout.on('data',v=>o+=v);p.on('error',reject);p.on('close',c=>c===0?resolve(JSON.parse(o.trim()||'null')):reject(Error('G654 concurrent SQL failed')));p.stdin.end(s);});}
async function http(path,key,token,body){const x=await fetch(api+path,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});return {status:x.status,data:await x.json().catch(()=>null)};}
const rpc=(name,args,token=service,key=service)=>http('/rest/v1/rpc/'+name,key,token,args);
const email='g654-'+randomUUID()+'@example.invalid',password=randomBytes(24).toString('base64url');
const user=await http('/auth/v1/admin/users',service,service,{email,password,email_confirm:true});assert.ok(user.status<300&&user.data?.id);
const login=await http('/auth/v1/token?grant_type=password',anon,anon,{email,password});assert.ok(login.status<300&&login.data?.access_token);
const token=login.data.access_token,actor=user.data.id;
sql(`INSERT INTO public.app_users VALUES ('${actor}','${actor}','Administrador',true);
 INSERT INTO public.app_admin_capabilities(auth_user_id,capability) VALUES ('${actor}','shopee_manage_cycle_policy');
 INSERT INTO shopee_push_private.accept_scope VALUES ('${account}',${shop}),('${other}',255964662);`);
const config=json('SELECT public.d11_fixture_config()');
const author=(operation,revision,conf)=>rpc('append_shopee_cycle_policy_revision',{p_account:account,p_expected_revision:revision,p_request:randomUUID(),p_operation:operation,p_config:conf,p_evidence:'fixture/g654-canonical'},token,anon);
const configured=await author('configure',0,config);assert.equal(configured.status,200);assert.equal(configured.data?.status,'recorded');
const engine=json("SELECT public.read_shopee_engine_scope('"+account+"')");assert.equal(engine.mode,'d11');assert.equal(engine.generation,0);
const t=Math.floor(Date.now()/1000)-60;
function event(sn,shopId=shop){const status='TO_CONFIRM_RECEIVE';const key=createHash('sha256').update(JSON.stringify(['shopee-order-status-v1',partner,shopId,sn,status,t])).digest('hex');assert.equal(json(fn('accept_order_status',key,partner,shopId,sn,status,t,t+1)).status,'stored');return key;}
const key=event('G654FIXTURE1'),key2=event('G654FIXTURE2'),foreign=event('G654FOREIGN1',255964662);
// Existing durable dispatch functions, not preseeded dispatched state.
for(let n=0;n<3;n++){
 let c=json('SELECT shopee_push_private.claim_dispatch()');
 if(!c){await new Promise(r=>setTimeout(r,1100));c=json('SELECT shopee_push_private.claim_dispatch()');}
 assert.ok(c?.eventKey);assert.equal(sql(fn('finish_dispatch',c.eventKey,c.generation,'accepted')),'true');
}
assert.equal(json(fn('read_versioned_pilot_event',foreign)),null);
const makeHint=makePushSelectionHintCandidate({enabled:true,readVersionedEvent:async k=>json(fn('read_versioned_pilot_event',k)),readAdmission:async k=>json(fn('read_shadow_admission',k))});
const hintFor=async k=>{const v=await makeHint({eventKey:k,taskId:pushTaskIdentity(k)});assert.equal(v.code,'hint_candidate_only');return v.hint;};
const hint=await hintFor(key),hint2=await hintFor(key2);
const acquire=async()=>{const v=await rpc('acquire_shopee_engine_preflight',{p_account:account});assert.equal(v.status,200);assert.equal(v.data?.status,'acquired');return v.data;};
const lease=await acquire();assert.equal(lease.policy_revision,1);assert.equal(lease.engine_generation,0);
const state=()=>json("SELECT to_jsonb(s) FROM public.shopee_cycle_state s WHERE channel_account_id='"+account+"'");
const counts=()=>json("SELECT jsonb_build_object('orders',(SELECT count(*) FROM public.orders),'queue',(SELECT count(*) FROM public.shopee_cycle_orders),'raw',(SELECT count(*) FROM public.marketplace_raw_snapshots),'shipping',(SELECT count(*) FROM public.shopee_shipping_arrangement_attempts),'documents',(SELECT count(*) FROM public.shopee_shipping_document_attempts))");
const before=state(),initialCounts=counts();
assert.equal(json(fn('directed_read_scope',key,randomUUID(),1,0)),null);
assert.equal(json(fn('directed_read_scope',key,lease.lease_id,2,0)),null);
assert.equal(json(fn('directed_read_scope',key,lease.lease_id,1,9)),null);
assert.equal(json(fn('directed_read_scope',foreign,lease.lease_id,1,0)),null);
for(const role of ['anon','authenticated','service_role']){
 assert.equal(sql("SELECT has_function_privilege('"+role+"','shopee_push_private.reserve_directed_read(text,uuid,integer,integer)','EXECUTE')"),'f');
 assert.equal(sql("SELECT has_table_privilege('"+role+"','shopee_push_private.directed_read_attempt','INSERT')"),'f');
}
const scopeFn=(name,a)=>fn(name,a.eventKey,a.leaseId,a.policyRevision,a.generation);
let calls=0;
const read=makeDirectedReadCandidate({enabled:true,
 reserve:a=>concurrent(scopeFn('reserve_directed_read',a)),
 readScope:async a=>json(scopeFn('directed_read_scope',a)),
 finish:async a=>sql(fn('finish_directed_read',a.eventKey,a.leaseId,a.policyRevision,a.generation,a.code))==='true',
 readConnection:async()=>({ok:true,payload:{shop_id:shop,partner_id:partner,access_token_expires_at:new Date(Date.now()+180000).toISOString(),access_token_ciphertext:'fixture'}}),
 decryptToken:async()=> 'local-fixture-token',getEnv:()=> 'local-fixture-key',
 fetchImpl:async(u,i)=>{calls++;assert.equal(u.origin,'https://partner.shopeemobile.com');assert.equal(u.pathname,'/api/v2/order/get_order_detail');assert.equal(i.method,'GET');assert.equal(u.searchParams.get('order_sn_list'),hint.orderSn);return new Response(JSON.stringify({request_id:'g654-fixture',error:'',response:{order_list:[{order_sn:hint.orderSn,order_status:hint.status,update_time:hint.updateTime}]}}),{status:200});}
});
const args={hint,leaseId:lease.lease_id,deadline:Date.now()+30000};
const results=await Promise.all([read(args),read(args)]);assert.deepEqual(results.map(v=>v.code).sort(),['detail_exact_version','directed_not_reserved']);assert.equal(calls,1);
for(const x of results){assert.equal(x.ordersWritten,0);assert.equal(x.effects,0);assert.equal(x.pollingRequired,true);}
assert.equal(json(fn('reserve_directed_read',key2,lease.lease_id,1,0)),null);
assert.deepEqual(state(),before);assert.deepEqual(counts(),initialCounts);
console.log('G654_CANONICAL_LEASE_AND_CONCURRENCY_PASS');
// Real canonical discovery recovers a synthetic order intentionally absent from Push.
const omitted='G654OMITTED1',lh='c'.repeat(64),dh='d'.repeat(64),window='update_time:'+before.time_from+'-'+before.time_to+':cursor:'+(before.cursor??'root');
const list={response:{order_list:[{order_sn:omitted}],more:false,next_cursor:null}};
const detail={response:{order_list:[{order_sn:omitted,create_time:t-60,update_time:t,order_status:'READY_TO_SHIP'}]}};
assert.equal(sql("SELECT count(*) FROM shopee_push_private.inbox WHERE order_sn="+lit(omitted)),'0');
sql(`INSERT INTO public.marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,external_entity_id,payload,payload_hash,observed_at) VALUES
 ('${account}','shopee_open_platform','live','order_list','/api/v2/order/get_order_list',${lit(window)},${lit(JSON.stringify(list))},'${lh}',clock_timestamp()),
 ('${account}','shopee_open_platform','live','order','/api/v2/order/get_order_detail',${lit(omitted)},${lit(JSON.stringify(detail))},'${dh}',clock_timestamp());`);
const fallback=await rpc('finish_shopee_d11_discovery',{p_account:account,p_lease:lease.lease_id,p_revision:1,p_list_hash:lh,p_detail_hashes:{[omitted]:dh}});
assert.equal(fallback.status,200);assert.equal(fallback.data?.status,'finished');assert.equal(fallback.data?.eligible,1);
assert.equal(sql("SELECT state FROM public.shopee_cycle_orders WHERE channel_account_id='"+account+"' AND order_sn="+lit(omitted)),'pending');
const after=counts();assert.equal(after.orders,initialCounts.orders);assert.equal(after.shipping,initialCounts.shipping);assert.equal(after.documents,initialCounts.documents);
assert.equal(state().lease_id,null);
console.log('G654_CANONICAL_POLLING_OMISSION_RECOVERY_PASS');
// Second real lease: event 2 can reserve only on the new lease; actual authenticated pause revokes it.
const next=await acquire();
assert.equal(json(fn('reserve_directed_read',key,next.lease_id,1,0)),null);
assert.ok(json(fn('reserve_directed_read',hint2.eventKey,next.lease_id,1,0)));
const paused=await author('pause',1,null);assert.equal(paused.status,200);assert.equal(paused.data?.status,'recorded');
assert.equal(json(fn('directed_read_scope',key2,next.lease_id,1,0)),null);
assert.equal(sql(fn('finish_directed_read',key2,next.lease_id,1,0,'detail_exact_version')),'false');
assert.equal(json(fn('reserve_directed_read',key2,next.lease_id,1,0)),null);
assert.equal(sql('SELECT count(*) FROM shopee_push_private.directed_read_attempt WHERE finished_at IS NULL'),'1');
console.log('G654_CANONICAL_AUTH_PAUSE_AND_NO_REPEAT_PASS');

 // G655 runtime authority proof: apply proposal only after prior assertions.
 const migration=spawnSync('psql',[...psqlArgs,'-f','supabase/proposals/G6_5_5_SHOPEE_DIRECTED_RUNTIME_UNAPPLIED.sql'],{encoding:'utf8',timeout:10000});
 assert.equal(migration.status,0,migration.stderr);
 sql("NOTIFY pgrst, 'reload schema';");
 await new Promise(r=>setTimeout(r,1500));
 // Reconfigure through actual local author; release old fixture lease via canonical finish.
 const released=await rpc('finish_shopee_d11_preflight',{p_account:account,p_lease:next.lease_id,p_revision:1,p_candidate:next.candidate_order_sn,p_code:'d11_preflight_unavailable'});
 assert.equal(released.data?.status,'finished');
 assert.equal((await author('configure',2,config)).data?.status,'recorded');
 const k3=event('G655FIXTURE3');
 await new Promise(r=>setTimeout(r,1100));
 const disp=json('SELECT shopee_push_private.claim_dispatch()');assert.equal(disp.eventKey,k3);assert.equal(sql(fn('finish_dispatch',k3,disp.generation,'accepted')),'true');
 const wg=Number(sql(fn('claim_shadow_work',k3)));assert.ok(wg>0);
 assert.equal(sql(fn('finish_shadow_work',k3,wg,'shadow_would_request_core_selection')),'true');
 const live=await acquire();assert.equal(live.policy_revision,3);
 const args3={p_operation:'select',p_account:account,p_lease:live.lease_id,p_revision:3,p_since:new Date(Date.now()-60000).toISOString(),p_until:new Date(Date.now()+60000).toISOString(),p_key:null,p_generation:null,p_code:null};
 for(const [tk,ky] of [[anon,anon],[token,anon]])assert.ok((await rpc('shopee_g655_directed',args3,tk,ky)).status>=400);
 const chosen=await rpc('shopee_g655_directed',args3);assert.equal(chosen.status,200);assert.equal(chosen.data?.status,'scope');assert.equal(chosen.data.scope.event.eventKey,k3);
 const reserve3={...args3,p_operation:'reserve',p_key:k3,p_generation:0};
 const rr=await Promise.all([rpc('shopee_g655_directed',reserve3),rpc('shopee_g655_directed',reserve3)]);
 assert.equal(rr.filter(x=>x.data?.status==='scope').length,1);
 assert.equal((await rpc('shopee_g655_directed',{...reserve3,p_operation:'scope'})).data?.status,'scope');
 assert.equal((await rpc('shopee_g655_directed',{...reserve3,p_operation:'finish',p_code:'detail_exact_version'})).data?.status,'finished');
 assert.equal((await rpc('shopee_g655_directed',{...reserve3,p_operation:'scope'})).data?.status,'refused');
 console.log('G655_SERVICE_ROLE_RUNTIME_PASS');

 // G656 uses separate opt-in and the SAME durable ledger, never a second reservation table.
 const m656=spawnSync('psql',[...psqlArgs,'-f','supabase/proposals/G6_5_6_SHOPEE_PRISCILA_DIRECTED_UNAPPLIED.sql'],{encoding:'utf8',timeout:10000});
 assert.equal(m656.status,0,m656.stderr);
 sql("NOTIFY pgrst, 'reload schema';");await new Promise(r=>setTimeout(r,1500));
 const configuredOther=await rpc('append_shopee_cycle_policy_revision',{p_account:other,p_expected_revision:0,p_request:randomUUID(),p_operation:'configure',p_config:config,p_evidence:'fixture/g656'},token,anon);
 assert.equal(configuredOther.data?.status,'recorded');
 const admissionOther=json(fn('read_shadow_admission',foreign));assert.equal(admissionOther.mode,'d11');assert.equal(admissionOther.accountId,other);
 const wOther=Number(sql(fn('claim_shadow_work',foreign)));assert.ok(wOther>0);
 assert.equal(sql(fn('finish_shadow_work',foreign,wOther,'shadow_would_request_core_selection')),'true');
 const lOther=await rpc('acquire_shopee_engine_preflight',{p_account:other});assert.equal(lOther.data?.status,'acquired');
 const aOther={...args3,p_account:other,p_lease:lOther.data.lease_id,p_revision:1,p_since:new Date(Date.now()-300000).toISOString(),p_until:new Date(Date.now()+60000).toISOString()};
 const fn656='shopee_g656_priscila_directed';
 for(const [tk,ky] of [[anon,anon],[token,anon]])assert.ok((await rpc(fn656,aOther,tk,ky)).status>=400);
 assert.equal((await rpc(fn656,{...aOther,p_account:account})).data?.status,'refused');
 assert.equal((await rpc(fn656,{...aOther,p_lease:live.lease_id})).data?.status,'refused');
 assert.equal((await rpc('shopee_g655_directed',aOther)).data?.status,'refused');
 const picked=await rpc(fn656,aOther);assert.equal(picked.data?.status,'scope');assert.equal(picked.data.scope.event.eventKey,foreign);
 const rOther={...aOther,p_operation:'reserve',p_key:foreign,p_generation:0};
 assert.equal((await rpc(fn656,{...rOther,p_key:k3})).data?.status,'refused');
 const both=await Promise.all([rpc(fn656,rOther),rpc(fn656,rOther)]);assert.equal(both.filter(x=>x.data?.status==='scope').length,1);
 assert.equal((await rpc(fn656,{...rOther,p_operation:'finish',p_code:'detail_exact_version'})).data?.status,'finished');
 assert.equal((await rpc(fn656,{...rOther,p_operation:'scope'})).data?.status,'refused');
 assert.equal((await rpc(fn656,{...aOther,p_until:new Date(Date.now()-1000).toISOString()})).data?.status,'refused');
 console.log('G656_PRISCILA_CANONICAL_ISOLATION_PASS');
