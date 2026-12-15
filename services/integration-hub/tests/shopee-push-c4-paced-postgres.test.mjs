import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHmac} from 'node:crypto';
import {makeOrderStatusReceiver} from '../src/shopee-push-order-status-candidate.mjs';
import {makeScopedPushClient} from '../src/shopee-push-persistence-transport-candidate.mjs';
import {makeScopedPushPersistence} from '../../../supabase/functions/shopee-push-persistence/handler.mjs';
import {makeRuntimeGateway} from '../../../supabase/functions/shopee-push-runtime/protocol.mjs';
import {makePrivatePushRuntime} from '../src/shopee-push-private-runtime-candidate.mjs';

// Real local SQL clock, published migrations, real runtime JS; no hosted Core or Google calls.
// Provider latency 250ms and Edge overhead 100ms are conservative *assumptions*, not measured p95.
test('C4 paced four-shop burst using real SQL clock and modeled transport (disposable)',{skip:process.env.SHOPEE_PUSH_C4_TEST!=='1',timeout:340000},async()=>{
 assert.equal(process.env.PGHOST,'127.0.0.1');assert.equal(process.env.PGDATABASE,'push_c4_disposable');assert.equal(process.env.PGUSER,'postgres');
 for(const k of ['PGSERVICE','PGSERVICEFILE','PGHOSTADDR'])assert.ok(!process.env[k]);
 const q=sql=>{const r=spawnSync('psql',['-X','-v','ON_ERROR_STOP=1','-Atq'],{input:sql,encoding:'utf8',timeout:5000});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 const literal=x=>"'"+String(x).replaceAll("'","''")+"'";
 q("DO $$ BEGIN IF to_regclass('public.channel_accounts') IS NOT NULL OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='shopee_push_private') THEN RAISE EXCEPTION 'not fresh'; END IF; END $$;");
 q("DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF; END $$;");
 const a='00000000-0000-4000-8000-000000000101',b='00000000-0000-4000-8000-000000000102';
 q(`CREATE TABLE public.digital_platforms(id uuid PRIMARY KEY,is_active boolean,group_type text,parent_id uuid,name text);
 CREATE TABLE public.channel_accounts(id uuid PRIMARY KEY,is_active boolean NOT NULL,platform_id uuid,name text);
 CREATE TABLE public.shopee_oauth_connections(channel_account_id uuid,environment text,partner_id bigint,shop_id bigint,shop_status text,authorization_expires_at timestamptz);
 CREATE TABLE public.shopee_cycle_policy_revisions(channel_account_id uuid,revision integer,environment text,shop_id bigint,partner_id bigint,enabled boolean,paused boolean,capabilities jsonb,authorized_at timestamptz,expires_at timestamptz,evidence_ref text,shipping_evidence_ref text,history_cutoff bigint);
 CREATE TABLE public.shopee_cycle_state(channel_account_id uuid PRIMARY KEY,halted_code text,lease_expires_at timestamptz);
 CREATE SCHEMA shopee_engine_private;
 CREATE TABLE shopee_engine_private.transitions(channel_account_id uuid,generation integer,shop_id bigint,partner_id bigint,to_mode text);
 INSERT INTO public.digital_platforms VALUES('00000000-0000-4000-8000-000000000201',true,'marketplace',NULL,'Shopee fixture');
 INSERT INTO public.channel_accounts VALUES('${a}',true,'00000000-0000-4000-8000-000000000201','FIXTURE A'),('${b}',true,'00000000-0000-4000-8000-000000000201','FIXTURE B');
 INSERT INTO public.shopee_oauth_connections VALUES('${a}','live',2047685,101,'NORMAL',now()+interval '1 day'),('${b}','live',2047685,102,'NORMAL',now()+interval '1 day');
 INSERT INTO public.shopee_cycle_policy_revisions VALUES('${a}',1,'live',101,2047685,true,false,'{"discover":true,"intake":true,"ship":false}',now()-interval '1 minute',now()+interval '1 day','fixture',NULL,1);
 INSERT INTO public.shopee_cycle_state VALUES('${a}',NULL,NULL);
 GRANT SELECT ON public.channel_accounts,public.digital_platforms,public.shopee_oauth_connections,public.shopee_cycle_state,public.shopee_cycle_policy_revisions TO service_role;
 GRANT USAGE ON SCHEMA shopee_engine_private TO service_role;
 GRANT SELECT ON shopee_engine_private.transitions TO service_role;`);
 q(readFileSync(new URL('./fixtures/e25-canonical-read-functions.sql',import.meta.url),'utf8'));
 q(readFileSync(new URL('../../../drizzle/migrations/0009_e2_7_shopee_push_persistence.sql',import.meta.url),'utf8'));
 q(readFileSync(new URL('../../../drizzle/migrations/0015_e2_8_g35_shopee_push_core_runtime_monitor.sql',import.meta.url),'utf8'));
 // Fixture models trusted backend access, not additional production RLS policies.
 for(const table of ['accept_scope','inbox','outbox','dispatch_account','shadow_work']){
  q('CREATE POLICY fixture_read ON shopee_push_private.'+table+' FOR SELECT TO service_role USING (true);');
  if(table!=='accept_scope')q('CREATE POLICY fixture_insert ON shopee_push_private.'+table+' FOR INSERT TO service_role WITH CHECK (true);');
  if(['outbox','dispatch_account','shadow_work'].includes(table))q('CREATE POLICY fixture_update ON shopee_push_private.'+table+' FOR UPDATE TO service_role USING (true) WITH CHECK (true);');
 }

 const c='00000000-0000-4000-8000-000000000103',d='00000000-0000-4000-8000-000000000104';
 q(`INSERT INTO public.channel_accounts VALUES('${c}',true,'00000000-0000-4000-8000-000000000201','FIXTURE C'),('${d}',true,'00000000-0000-4000-8000-000000000201','FIXTURE D');
 INSERT INTO public.shopee_oauth_connections VALUES('${c}','live',2047685,103,'NORMAL',now()+interval '1 day'),('${d}','live',2047685,104,'NORMAL',now()+interval '1 day');
 INSERT INTO public.shopee_cycle_policy_revisions SELECT '${c}',revision,environment,103,partner_id,enabled,paused,capabilities,authorized_at,expires_at,evidence_ref,shipping_evidence_ref,history_cutoff FROM public.shopee_cycle_policy_revisions WHERE channel_account_id='${a}';
 INSERT INTO public.shopee_cycle_policy_revisions SELECT '${b}',revision,environment,102,partner_id,enabled,true,capabilities,authorized_at,expires_at,evidence_ref,shipping_evidence_ref,history_cutoff FROM public.shopee_cycle_policy_revisions WHERE channel_account_id='${a}';
 INSERT INTO public.shopee_cycle_state VALUES('${b}',NULL,NULL),('${c}',NULL,NULL);
 INSERT INTO shopee_push_private.accept_scope VALUES('${a}',101),('${b}',102),('${c}',103),('${d}',104);`);

 for(const [op,clause] of [['SELECT','USING (true)'],['INSERT','WITH CHECK (true)'],['UPDATE','USING (true) WITH CHECK (true)']])
  q('CREATE POLICY fixture_replay_'+op.toLowerCase()+' ON shopee_push_private.runtime_request FOR '+op+' TO service_role '+clause+';');
 const s=sql=>q('SET ROLE service_role; '+sql);
 const snapshot=()=>JSON.parse(q('SELECT shopee_push_private.monitor_snapshot();'));
 const commercial=()=>q("SELECT jsonb_build_array((SELECT jsonb_agg(to_jsonb(t) ORDER BY channel_account_id) FROM public.shopee_cycle_state t),(SELECT jsonb_agg(to_jsonb(t) ORDER BY channel_account_id,revision) FROM public.shopee_cycle_policy_revisions t),(SELECT jsonb_agg(to_jsonb(t) ORDER BY channel_account_id) FROM public.shopee_oauth_connections t));");
 const before=commercial(),url='https://example.invalid/push',partnerKey='fixture-only-partner',secret='fixture-only-persistence';
 let losePersist=true,loseQueue=false,loseDispatchFinish=false,loseWorkerFinish=false;
 const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const persistGateway=makeScopedPushPersistence({enabled:true,secret,partnerId:2047685,commit:async e=>JSON.parse(s('SELECT public.accept_shopee_push_shadow_event('+[literal(e.eventKey),e.partnerId,e.shopId,literal(e.orderSn),literal(e.status),e.updateTime,e.deliveryTime].join(',')+');'))});
 const persist=makeScopedPushClient({enabled:true,secret,send:async req=>{const r=await persistGateway(req);if(losePersist&&r.status===200){losePersist=false;throw Error('fixture lost commit response');}return r;}});
 const receiver=makeOrderStatusReceiver({enabled:true,callbackUrl:url,partnerId:2047685,partnerKey,persist});
 const request=(shop,n,delivery=1000)=>{const rawBody=Buffer.from(JSON.stringify({code:3,shop_id:shop,timestamp:delivery,data:{ordersn:'FIXTURE'+String(n).padStart(4,'0'),status:'READY_TO_SHIP',update_time:100+n}}));return {method:'POST',rawBody,authorization:createHmac('sha256',partnerKey).update(url+'|').update(rawBody).digest('hex')};};
 assert.equal((await receiver(request(101,1))).status,503);
 assert.equal((await receiver(request(101,1,1001))).status,204);
 assert.equal((await receiver(request(105,1))).status,503);
 assert.equal((await receiver({...request(101,2),authorization:'0'.repeat(64)})).status,401);
 for(let n=25;n>=1;n--)for(const shop of [101,102,103,104])assert.equal((await receiver(request(shop,n))).status,204);
 for(const shop of [101,102,103,104])assert.equal((await receiver(request(shop,1,1002))).status,204);
 const initial=snapshot();assert.equal(initial.accounts.length,4);assert.ok(initial.accounts.every(x=>x.receivedTotal===25&&x.pending===25));
 const keys=new Set(),queue=new Map();let duplicates=0,workerRuntime; const ackMs=[];
 const ds='a'.repeat(64),ws='b'.repeat(64),workerUrl='https://fixture-worker.run.app/internal/shopee/push/shadow';
 const gateway=makeRuntimeGateway({enabled:{dispatch:true,worker:true},secrets:{dispatch:ds,worker:ws},execute:async x=>{
  const result=JSON.parse(s('SELECT public.shopee_push_runtime_call('+[literal(x.role),literal(x.id),x.timestamp,literal(x.action),literal(JSON.stringify(x.args))+'::jsonb'].join(',')+');'));
  if(x.role==='dispatch'&&x.action==='finish'&&loseDispatchFinish&&result===true){loseDispatchFinish=false;throw Error('fixture lost dispatch finish receipt after commit');}
  if(x.role==='worker'&&x.action==='finish'&&loseWorkerFinish&&result===true){loseWorkerFinish=false;throw Error('fixture lost worker finish receipt after commit');}
  return result;
 }});
 const call=(runtime,role,value)=>runtime({method:'POST',url:'/internal/shopee/push/'+role,body:Buffer.from(JSON.stringify(value)),headers:{'content-type':'application/json'}});
 const reply=(value,status=200)=>new Response(JSON.stringify(value),{status});
 const fetchImpl=async(url,opt)=>{
  if(url.startsWith('https://cloudtasks.googleapis.com/')){
   if(opt.method==='GET'){const name=url.slice('https://cloudtasks.googleapis.com/v2/'.length).split('?')[0];return queue.has(name)?reply(queue.get(name)):reply({},404);}
   const t=JSON.parse(opt.body).task;if(queue.has(t.name)){duplicates++;return reply({},409);}
   const value=JSON.parse(Buffer.from(t.httpRequest.body,'base64'));
   queue.set(t.name,t);keys.add(value.eventKey);
   await sleep(250);
   return reply(t);
  }
  assert.ok(url.endsWith('/functions/v1/shopee-push-runtime'));await sleep(100);
  const h=opt.headers;const r=await gateway({body:opt.body,role:h['x-push-role'],timestamp:h['x-push-timestamp'],id:h['x-push-request-id'],signature:h['x-push-signature']});
  return reply(r.body,r.status);
 };
 const queueConfig={project:'fixture-project',region:'southamerica-east1',queue:'fixture-push',workerUrl,invokerEmail:'fixture-invoker@fixture-project.iam.gserviceaccount.com'};
 const makeDispatcher=()=>makePrivatePushRuntime({role:'dispatch',enabled:true,secret:ds,queueConfig,fetchImpl,getAccessToken:async()=> 'fixture-token',maxClaims:32});
 workerRuntime=makePrivatePushRuntime({role:'worker',enabled:true,secret:ws,fetchImpl});
 const dispatch=makeDispatcher();
 // Runtime OFF is a safe consumer pause; queue/backlog remain intact.
 assert.equal(await call(makePrivatePushRuntime({role:'dispatch'}),'dispatch',{}),503);
 assert.equal(await call(makePrivatePushRuntime({role:'worker'}),'shadow',{}),503);
 assert.deepEqual(snapshot().accounts.map(x=>x.pending),[25,25,25,25]);
 const start=performance.now(), received=Date.now(), batches=[];
 // No due-time writes. Scheduler windows are real 60s; worker modeled conservatively
 // serial after each dispatch window, one delivery start per second or slower.
 for(let i=0;i<5&&ackMs.length<100;i++){
  const wait=start+i*60000-performance.now();if(wait>0)await sleep(wait);
  const t=performance.now(),beforeKeys=keys.size;
  assert.equal(await call(dispatch,'dispatch',{}),204);
  const durationMs=Math.round(performance.now()-t);
  assert.ok(durationMs<60000,'dispatcher overlapped scheduler window');
  const counts=snapshot().accounts.map(x=>25-x.pending-x.leased);
  assert.ok(Math.max(...counts)-Math.min(...counts)<=2,'unfair dispatch share');
  batches.push({window:i+1,dispatched:keys.size-beforeKeys,durationMs,counts});
  console.log(JSON.stringify({proof:'C4_BATCH',...batches.at(-1)}));
  let next=performance.now();
  for(const [name,task] of queue){
   const wait=next-performance.now();if(wait>0)await sleep(wait);
   next=performance.now()+1000;
   const value=JSON.parse(Buffer.from(task.httpRequest.body,'base64'));
   assert.equal(await call(workerRuntime,'shadow',value),204);
   ackMs.push(Date.now()-received);queue.delete(name);
  }
 }
 const elapsedMs=Math.round(performance.now()-start);
 assert.equal(keys.size,100);assert.equal(ackMs.length,100);assert.equal(duplicates,0);
 assert.ok(elapsedMs<=300000,'burst drain >5min');
 const p95AckMs=ackMs.slice().sort((a,b)=>a-b)[94];assert.ok(p95AckMs<=300000);
 const final=snapshot();
 assert.ok(final.accounts.every(x=>x.receivedTotal===25&&x.shadowCompleted===25&&x.pending===0&&x.leased===0&&x.dispatchReview===0&&x.workerReview===0));
 assert.equal(final.accounts.find(x=>x.shopId===101).wouldSelect,25);
 assert.equal(final.accounts.find(x=>x.shopId===103).wouldSelect,25);
 assert.equal(final.accounts.find(x=>x.shopId===102).notAdmitted,25);
 assert.equal(q("SELECT count(*) FROM shopee_push_private.shadow_work WHERE result_code='shadow_scope_mismatch';"),'25');
 assert.equal(q('SELECT count(*) FROM shopee_push_private.inbox;'),'100');
 assert.equal(q('SELECT count(*) FROM shopee_push_private.outbox;'),'100');
 assert.equal(q('SELECT count(*) FROM shopee_push_private.monitor_recovery(20);'),'0');
 assert.equal(commercial(),before);assert.equal(queue.size,0);
 console.log(JSON.stringify({proof:'C4_PACED_CORE_MODEL',events:100,completed:100,elapsedMs,p95AckMs,batches,commercialStateUnchanged:true,provider:'simulated_250ms',edge:'simulated_100ms_plus_real_local_sql',clock:'real_no_due_time_override',ackReference:'start_after_fixture_ingress'}));
});
