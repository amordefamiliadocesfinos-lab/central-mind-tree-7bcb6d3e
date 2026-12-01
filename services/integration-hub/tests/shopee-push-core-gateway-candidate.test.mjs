import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {makeScopedPushClient} from '../src/shopee-push-persistence-transport-candidate.mjs';
import {makeScopedPushPersistence} from '../../../supabase/functions/shopee-push-persistence/handler.mjs';
test('Core verifier interoperates with existing client; wrong secret and disabled fail closed',async()=>{
 const event={schemaVersion:1,partnerId:2047685,shopId:101,code:3,orderSn:'FIXTURE1',status:'READY_TO_SHIP',updateTime:100,deliveryTime:101};
 event.eventKey=createHash('sha256').update(JSON.stringify(['shopee-order-status-v1',event.partnerId,event.shopId,event.orderSn,event.status,event.updateTime])).digest('hex');
 let writes=0;
 const server=makeScopedPushPersistence({enabled:true,secret:'fixture',partnerId:2047685,commit:async e=>{writes++;return {status:'stored',eventKey:e.eventKey};}});
 const client=makeScopedPushClient({enabled:true,secret:'fixture',send:server});
 assert.deepEqual(await client(event),{status:'stored',eventKey:event.eventKey});
 await assert.rejects(makeScopedPushClient({enabled:true,secret:'wrong',send:server})(event));
 await assert.rejects(makeScopedPushClient({enabled:true,secret:'fixture',send:makeScopedPushPersistence()})(event));
 assert.equal(writes,1);
});
test('E2.7 gateway role and scoped transaction (disposable)',{skip:process.env.SHOPEE_PUSH_GATEWAY_TEST!=='1',timeout:60000},()=>{
 assert.equal(process.env.PGHOST,'127.0.0.1');assert.equal(process.env.PGDATABASE,'push_e27_gateway_disposable');assert.equal(process.env.PGUSER,'postgres');
 for(const k of ['PGSERVICE','PGSERVICEFILE','PGHOSTADDR'])assert.ok(!process.env[k]);
 const run=sql=>spawnSync('psql',['-X','-v','ON_ERROR_STOP=1','-Atq'],{input:sql,encoding:'utf8',timeout:5000});
 const q=sql=>{const r=run(sql);assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 const denied=(sql,pattern)=>{const r=run(sql);assert.notEqual(r.status,0);assert.match(r.stderr,pattern);};
 q("DO $$ BEGIN IF to_regclass('public.channel_accounts') IS NOT NULL OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='shopee_push_private') THEN RAISE EXCEPTION 'not fresh'; END IF; END $$;");
 q("DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF; END $$;");
 q("CREATE TABLE public.channel_accounts(id uuid PRIMARY KEY,is_active boolean NOT NULL); CREATE TABLE public.shopee_oauth_connections(channel_account_id uuid,environment text,partner_id bigint,shop_id bigint); INSERT INTO public.channel_accounts VALUES('00000000-0000-4000-8000-000000000101',true); INSERT INTO public.shopee_oauth_connections VALUES('00000000-0000-4000-8000-000000000101','live',2047685,101); GRANT SELECT ON public.channel_accounts,public.shopee_oauth_connections TO service_role;");
 for(const f of ['E2_3_SHOPEE_PUSH_INBOX_OUTBOX_UNAPPLIED.sql','E2_7_SHOPEE_PUSH_CORE_GATEWAY_UNAPPLIED.sql'])q(readFileSync(new URL('../../../supabase/proposals/'+f,import.meta.url),'utf8'));
 // Fixtures model the existing trusted backend's RLS access without altering shared role.
 for(const table of ['accept_scope','inbox','outbox']){q('CREATE POLICY fixture_read ON shopee_push_private.'+table+' FOR SELECT TO service_role USING (true);');if(table!=='accept_scope')q('CREATE POLICY fixture_insert ON shopee_push_private.'+table+' FOR INSERT TO service_role WITH CHECK (true);');}
 const call="SELECT public.accept_shopee_push_shadow_event('"+'a'.repeat(64)+"',2047685,101,'FIXTURE1','READY_TO_SHIP',100,101);";
 denied('SET ROLE service_role; '+call,/push_scope_denied/);
 q("INSERT INTO shopee_push_private.accept_scope VALUES('00000000-0000-4000-8000-000000000101',101);");
 for(const role of ['anon','authenticated'])denied('SET ROLE '+role+'; '+call,/permission denied/);
 assert.equal(JSON.parse(q('SET ROLE service_role; '+call)).status,'stored');
 assert.equal(JSON.parse(q('SET ROLE service_role; '+call)).status,'duplicate');
 q('DELETE FROM shopee_push_private.accept_scope;');
 denied('SET ROLE service_role; '+call,/push_scope_denied/);
 assert.equal(q("SELECT (SELECT count(*) FROM shopee_push_private.inbox)||':'||(SELECT count(*) FROM shopee_push_private.outbox);"),'1:1');
 console.log('E2.7 scoped Core gateway receipt and role proof complete');
});
