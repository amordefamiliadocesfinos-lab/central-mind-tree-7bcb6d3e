import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,createHash,randomUUID} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {makeScopedPushPersistence,makeScopedPushClient} from '../src/shopee-push-persistence-transport-candidate.mjs';
import {makeOrderStatusReceiver} from '../src/shopee-push-order-status-candidate.mjs';
const secret='fixture-push-only',partnerKey='fixture-shopee-only',url='https://example.invalid/push';
const event={schemaVersion:1,partnerId:99,shopId:101,code:3,orderSn:'FIXTURE1',status:'READY_TO_SHIP',updateTime:100,deliveryTime:101};
event.eventKey=createHash('sha256').update(JSON.stringify(['shopee-order-status-v1',99,101,'FIXTURE1','READY_TO_SHIP',100])).digest('hex');
function signed(payload,key=secret,timestamp=String(Math.floor(Date.now()/1000))){
 const body=Buffer.from(JSON.stringify(payload)),id=randomUUID();
 const mac=createHmac('sha256',key).update('push-persist-v1\n'+timestamp+'\n'+id+'\n'+createHash('sha256').update(body).digest('hex')).digest('hex');
 return {body,id,timestamp,mac};
}
const payload={action:'shopee.push.order_status.accept',event};
test('scoped persistence rejects wrong authority, stale signature, commercial action and forged identity',async()=>{
 let calls=0;const handler=makeScopedPushPersistence({enabled:true,secret,partnerId:99,commit:async e=>{calls++;return {status:'stored',eventKey:e.eventKey};}});
 for(const req of [signed(payload,'other'),signed(payload,secret,'1')])assert.equal((await handler(req)).status,401);
 for(const value of [{...payload,action:'shopee.order.create'},{...payload,event:{...event,shopId:102}},{...payload,event:{...event,accountId:'fake'}}])assert.equal((await handler(signed(value))).status,400);
 assert.equal(calls,0);
 assert.equal((await makeScopedPushPersistence({secret,partnerId:99,commit:async()=>{throw Error();}})(signed(payload))).status,503);
});
test('scoped client refuses incorrect or uncertain receipt',async()=>{
 for(const send of [async()=>({status:200,body:{status:'stored',eventKey:event.eventKey,requestId:'wrong'}}),async()=>({status:503}),async()=>{throw Error('lost');}])await assert.rejects(makeScopedPushClient({enabled:true,secret,send})(event));
});
test('E2.3 authenticated receiver to real commit and lost receipt recovery (disposable)',{skip:process.env.SHOPEE_PUSH_TRANSPORT_TEST!=='1',timeout:30000},async()=>{
 assert.equal(process.env.PGHOST,'127.0.0.1');assert.equal(process.env.PGDATABASE,'push_e23_transport_disposable');assert.equal(process.env.PGUSER,'postgres');
 for(const k of ['PGSERVICE','PGSERVICEFILE','PGHOSTADDR'])assert.ok(!process.env[k]);
 const args=['-X','-v','ON_ERROR_STOP=1','-Atq'];
 const query=sql=>{const r=spawnSync('psql',args,{input:sql,encoding:'utf8',timeout:5000});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 query("DO $$ BEGIN IF to_regclass('public.channel_accounts') IS NOT NULL OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='shopee_push_private') THEN RAISE EXCEPTION 'not fresh'; END IF; END $$;");
 query("DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF; END $$;");
 query("CREATE TABLE public.channel_accounts(id uuid PRIMARY KEY,is_active boolean NOT NULL); CREATE TABLE public.shopee_oauth_connections(channel_account_id uuid,environment text,partner_id bigint,shop_id bigint); INSERT INTO public.channel_accounts VALUES('00000000-0000-4000-8000-000000000101',true); INSERT INTO public.shopee_oauth_connections VALUES('00000000-0000-4000-8000-000000000101','live',99,101);");
 query(readFileSync(new URL('../../../supabase/proposals/E2_3_SHOPEE_PUSH_INBOX_OUTBOX_UNAPPLIED.sql',import.meta.url),'utf8'));
 const counts=()=>query("SELECT (SELECT count(*) FROM shopee_push_private.inbox)||':'||(SELECT count(*) FROM shopee_push_private.outbox);");
 let lose=true,committed=[];
 const commit=async e=>{
  // Fixture uses owner connection ONLY in disposable DB. No production authority proof.
  assert.equal(e.partnerId,99);assert.equal(e.shopId,101);assert.equal(e.orderSn,'FIXTURE1');assert.equal(e.status,'READY_TO_SHIP');assert.equal(e.updateTime,100);
  const sql="BEGIN; SELECT shopee_push_private.accept_order_status('"+e.eventKey+"',99,101,'FIXTURE1','READY_TO_SHIP',100,101); COMMIT;";
  const child=spawn('psql',args,{stdio:['pipe','pipe','pipe']});
  let out='',err='';child.stdout.on('data',x=>out+=x);child.stderr.on('data',x=>err+=x);
  const done=new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',s=>s===0?resolve():reject(Error(err)));});
  child.stdin.end(sql);await done;const r=JSON.parse(out.trim());assert.equal(counts(),'1:1');committed.push(r.status);return r;
 };
 const handler=makeScopedPushPersistence({enabled:true,secret,partnerId:99,commit});
 const client=makeScopedPushClient({enabled:true,secret,send:async req=>{const r=await handler(req);if(lose){lose=false;throw Error('synthetic response lost after commit');}return r;}});
 const receive=makeOrderStatusReceiver({enabled:true,callbackUrl:url,partnerId:99,partnerKey,persist:client});
 const rawBody=Buffer.from(JSON.stringify({code:3,shop_id:101,timestamp:101,data:{ordersn:'FIXTURE1',status:'READY_TO_SHIP',update_time:100}}));
 const request={method:'POST',rawBody,authorization:createHmac('sha256',partnerKey).update(url+'|').update(rawBody).digest('hex')};
 assert.equal(counts(),'0:0');
 assert.deepEqual(await receive(request),{status:503,body:''});assert.equal(counts(),'1:1');
 assert.deepEqual(await receive(request),{status:204,body:''});assert.equal(counts(),'1:1');
 assert.deepEqual(committed,['stored','duplicate']);
 console.log('E2.3 scoped transport: commit then lost receipt then duplicate ACK verified');
});
