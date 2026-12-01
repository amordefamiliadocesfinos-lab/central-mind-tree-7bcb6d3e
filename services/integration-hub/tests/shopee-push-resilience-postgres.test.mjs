import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import {makeOrderStatusReceiver} from '../src/shopee-push-order-status-candidate.mjs';
import {makePushDispatcher,pushTaskIdentity} from '../src/shopee-push-dispatch-candidate.mjs';
test('E2.6 persistent backlog, killed process, bounded retries and shadow fencing (disposable)',{skip:process.env.SHOPEE_PUSH_RESILIENCE_TEST!=='1',timeout:90000},async()=>{
 assert.equal(process.env.PGHOST,'127.0.0.1');assert.equal(process.env.PGDATABASE,'push_e26_disposable');assert.equal(process.env.PGUSER,'postgres');
 for(const k of ['PGSERVICE','PGSERVICEFILE','PGHOSTADDR'])assert.ok(!process.env[k]);
 const args=['-X','-v','ON_ERROR_STOP=1','-Atq'];
 function q(sql){const r=spawnSync('psql',args,{input:sql,encoding:'utf8',timeout:5000});assert.equal(r.error,undefined);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
 q("DO $$ BEGIN IF to_regclass('public.channel_accounts') IS NOT NULL OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='shopee_push_private') THEN RAISE EXCEPTION 'not fresh'; END IF; END $$;");
 q("DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF; END $$;");
 q("CREATE TABLE public.channel_accounts(id uuid PRIMARY KEY,is_active boolean NOT NULL); CREATE TABLE public.shopee_oauth_connections(channel_account_id uuid,environment text,partner_id bigint,shop_id bigint); INSERT INTO public.channel_accounts VALUES('00000000-0000-4000-8000-000000000101',true); INSERT INTO public.shopee_oauth_connections VALUES('00000000-0000-4000-8000-000000000101','live',99,101);");
 for(const f of ['E2_3_SHOPEE_PUSH_INBOX_OUTBOX_UNAPPLIED.sql','E2_4_SHOPEE_PUSH_DISPATCH_UNAPPLIED.sql','E2_6_SHOPEE_PUSH_SHADOW_RECEIPT_UNAPPLIED.sql'])q(readFileSync(new URL('../../../supabase/proposals/'+f,import.meta.url),'utf8'));
 const url='https://example.invalid/push',secret='fixture-key';let coreDown=false;
 const receive=makeOrderStatusReceiver({enabled:true,callbackUrl:url,partnerId:99,partnerKey:secret,persist:async e=>{
 if(coreDown)throw Error('core outage');
 assert.match(e.eventKey,/^[0-9a-f]{64}$/);assert.equal(e.partnerId,99);assert.equal(e.shopId,101);assert.equal(e.orderSn,'FIXTURE1');assert.equal(e.status,'READY_TO_SHIP');assert.ok(Number.isSafeInteger(e.updateTime));assert.ok(Number.isSafeInteger(e.deliveryTime));
 return JSON.parse(q("SELECT shopee_push_private.accept_order_status('"+e.eventKey+"',99,101,'FIXTURE1','READY_TO_SHIP',"+e.updateTime+","+e.deliveryTime+");"));
 }});
 function req(n){const rawBody=Buffer.from(JSON.stringify({code:3,shop_id:101,timestamp:200,data:{ordersn:'FIXTURE1',status:'READY_TO_SHIP',update_time:n}}));return {method:'POST',rawBody,authorization:createHmac('sha256',secret).update(url+'|').update(rawBody).digest('hex')};}
 coreDown=true;assert.equal((await receive(req(120))).status,503);coreDown=false;
 for(let n=120;n>=101;n--)assert.equal((await receive(req(n))).status,204);
 assert.equal((await receive(req(120))).status,204);
 assert.equal(q("SELECT count(*)||':'||count(DISTINCT update_time) FROM shopee_push_private.inbox;"),'20:20');
 const claim=()=>JSON.parse(q("SELECT coalesce(shopee_push_private.claim_dispatch(),'null'::jsonb);"));
 const finish=(k,g,o)=>{assert.match(k,/^[0-9a-f]{64}$/);assert.ok(Number.isSafeInteger(g));assert.ok(['accepted','retry'].includes(o));return q("SELECT shopee_push_private.finish_dispatch('"+k+"',"+g+",'"+o+"');")==='t';};
 const due=()=>q("UPDATE shopee_push_private.dispatch_account SET next_dispatch_at=now()-interval '1 second';");
 // Real child process commits a claim and remains alive; kill after database confirms committed lease.
 const child=spawn(process.execPath,['--input-type=module','-e',"import {spawnSync} from 'node:child_process';const r=spawnSync('psql',['-X','-v','ON_ERROR_STOP=1','-Atq'],{input:'SELECT shopee_push_private.claim_dispatch();',encoding:'utf8'});if(r.status!==0)process.exit(2);process.stdout.write(r.stdout);setInterval(()=>{},1000);"],{stdio:['ignore','pipe','pipe']});
 const closed=new Promise(resolve=>child.once('close',(code,signal)=>resolve({code,signal})));
 let first;
 try{first=await new Promise((resolve,reject)=>{let s='';const timer=setTimeout(()=>reject(Error('child claim timeout')),10000);child.stdout.on('data',x=>{s+=x;if(s.includes('\n')){clearTimeout(timer);try{resolve(JSON.parse(s.trim()));}catch(e){reject(e);}}});child.once('error',e=>{clearTimeout(timer);reject(e);});child.once('exit',()=>{clearTimeout(timer);reject(Error('child exited before claim'));});});
 assert.equal(q("SELECT count(*) FROM shopee_push_private.outbox WHERE dispatch_state='leased';"),'1');
 assert.equal(claim(),null);
 }finally{child.kill('SIGKILL');await closed;}
 assert.equal(q("SELECT count(*) FROM shopee_push_private.outbox WHERE dispatch_state='leased';"),'1');
 q("UPDATE shopee_push_private.outbox SET lease_until=now()-interval '1 second' WHERE dispatch_state='leased';");due();
 const recovered=claim();assert.equal(recovered.eventKey,first.eventKey);assert.equal(recovered.generation,first.generation+1);assert.equal(finish(first.eventKey,first.generation,'accepted'),false);
 assert.equal(finish(recovered.eventKey,recovered.generation,'retry'),true);
 // Other backlog progresses while retry is deferred; simulated clock advancement only for fixture.
 due();const next=claim();assert.notEqual(next.eventKey,first.eventKey);assert.equal(finish(next.eventKey,next.generation,'accepted'),true);
 // Exhaust all remaining retries for first task, with durable DB state and queue outage.
 for(let i=3;i<=8;i++){
 q("UPDATE shopee_push_private.outbox SET available_at=now()-interval '1 hour' WHERE event_key='"+first.eventKey+"';");due();
 const dispatcher=makePushDispatcher({enabled:true,claim:async()=>claim(),finish:async(...a)=>finish(...a),enqueue:async()=>{throw Error('queue outage');},lookup:async()=>{throw Error('queue outage');}});
 assert.equal((await dispatcher()).result,'retry_scheduled');
 assert.equal(q("SELECT attempt_count FROM shopee_push_private.outbox WHERE event_key='"+first.eventKey+"';"),String(i));
 }
 assert.equal(q("SELECT dispatch_state FROM shopee_push_private.outbox WHERE event_key='"+first.eventKey+"';"),'review');
 // Shadow receipt fencing, separate from dispatch and commercial effects.
 const k=next.eventKey;
 assert.equal(q("SELECT shopee_push_private.claim_shadow_work('"+k+"');"),'1');
 assert.equal(q("SELECT coalesce(shopee_push_private.claim_shadow_work('"+k+"'),0);"),'0');
 q("UPDATE shopee_push_private.shadow_work SET lease_until=now()-interval '1 second' WHERE event_key='"+k+"';");
 assert.equal(q("SELECT shopee_push_private.claim_shadow_work('"+k+"');"),'2');
 assert.equal(q("SELECT shopee_push_private.finish_shadow_work('"+k+"',1,'shadow_busy');"),'f');
 assert.equal(q("SELECT shopee_push_private.finish_shadow_work('"+k+"',2,'shadow_would_request_core_selection');"),'t');
 assert.equal(q("SELECT coalesce(shopee_push_private.claim_shadow_work('"+k+"'),0);"),'0');
 assert.equal(q("SELECT status FROM shopee_push_private.shadow_work;"),'completed');
 for(const role of ['anon','authenticated','service_role'])assert.equal(q("SELECT has_function_privilege('"+role+"','shopee_push_private.claim_shadow_work(text)','EXECUTE');"),'f');
 assert.equal(q("SELECT count(*) FROM shopee_push_private.outbox;"),'20');
 assert.equal(q("SELECT count(*) FROM shopee_push_private.outbox WHERE dispatch_state='pending';"),'18');
 console.log('E2.6 persistent backlog, process kill, retry exhaustion and shadow fencing proof complete');
});
