import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
test('E2.7 scoped direct database authority (disposable)',{skip:process.env.SHOPEE_PUSH_AUTHORITY_TEST!=='1',timeout:60000},()=>{
 assert.equal(process.env.PGHOST,'127.0.0.1');assert.equal(process.env.PGDATABASE,'push_e27_authority_disposable');assert.equal(process.env.PGUSER,'postgres');
 for(const k of ['PGSERVICE','PGSERVICEFILE','PGHOSTADDR'])assert.ok(!process.env[k]);
 function run(sql){return spawnSync('psql',['-X','-v','ON_ERROR_STOP=1','-Atq'],{input:sql,encoding:'utf8',timeout:5000});}
 function q(sql){const r=run(sql);assert.equal(r.error,undefined);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
 function denied(sql,pattern){const r=run(sql);assert.equal(r.error,undefined);assert.notEqual(r.status,0);assert.match(r.stderr,pattern);}
 q("DO $$ BEGIN IF to_regclass('public.channel_accounts') IS NOT NULL OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='shopee_push_private') OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('shopee_push_accept_owner','shopee_push_accept_runtime')) THEN RAISE EXCEPTION 'not fresh'; END IF; END $$;");
 q("DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF; END $$;");
 q(`CREATE TABLE public.channel_accounts(id uuid PRIMARY KEY,is_active boolean NOT NULL);
 CREATE TABLE public.shopee_oauth_connections(channel_account_id uuid,environment text,partner_id bigint,shop_id bigint,secret_fixture text);
 ALTER TABLE public.channel_accounts ENABLE ROW LEVEL SECURITY; ALTER TABLE public.shopee_oauth_connections ENABLE ROW LEVEL SECURITY;
 INSERT INTO public.channel_accounts VALUES('00000000-0000-4000-8000-000000000101',true),('00000000-0000-4000-8000-000000000102',true);
 INSERT INTO public.shopee_oauth_connections VALUES('00000000-0000-4000-8000-000000000101','live',2047685,101,'fixture-only'),('00000000-0000-4000-8000-000000000102','live',2047685,102,'fixture-only');`);
 for(const f of ['E2_3_SHOPEE_PUSH_INBOX_OUTBOX_UNAPPLIED.sql','E2_7_SHOPEE_PUSH_ACCEPT_AUTHORITY_UNAPPLIED.sql'])q(readFileSync(new URL('../../../supabase/proposals/'+f,import.meta.url),'utf8'));
 const fn='shopee_push_private.accept_scoped_order_status';
 const call=(shop=101,partner=2047685,key='a'.repeat(64))=>"SELECT "+fn+"('"+key+"',"+partner+","+shop+",'FIXTURE1','READY_TO_SHIP',100,101);";
 const asRuntime="SET SESSION AUTHORIZATION shopee_push_accept_runtime; ";
 denied(asRuntime+call(),/push_scope_denied/);
 q("INSERT INTO shopee_push_private.accept_scope VALUES('00000000-0000-4000-8000-000000000101',101);");
 assert.equal(JSON.parse(q(asRuntime+call())).status,'stored');
 assert.equal(JSON.parse(q(asRuntime+call())).status,'duplicate');
 denied(asRuntime+call(102,2047685,'b'.repeat(64)),/push_scope_denied/);
 denied(asRuntime+call(101,99),/push_scope_denied/);
 denied(asRuntime+"SELECT * FROM shopee_push_private.inbox;",/permission denied/);
 denied(asRuntime+"DELETE FROM shopee_push_private.outbox;",/permission denied/);
 denied(asRuntime+"SELECT secret_fixture FROM public.shopee_oauth_connections;",/permission denied/);
 denied(asRuntime+"SET ROLE shopee_push_accept_owner;",/permission denied/);
 denied("SET SESSION AUTHORIZATION shopee_push_accept_owner; SELECT secret_fixture FROM public.shopee_oauth_connections;",/permission denied/);
 for(const role of ['anon','authenticated','service_role'])denied("SET SESSION AUTHORIZATION "+role+"; "+call(),/permission denied/);
 q("INSERT INTO public.shopee_oauth_connections VALUES('00000000-0000-4000-8000-000000000102','live',2047685,101,'fixture-only');");
 denied(asRuntime+call(),/push_scope_denied/);
 q("DELETE FROM shopee_push_private.accept_scope;");
 denied(asRuntime+call(),/push_scope_denied/);
 assert.equal(q("SELECT (SELECT count(*) FROM shopee_push_private.inbox)||':'||(SELECT count(*) FROM shopee_push_private.outbox);"),'1:1');
 console.log('E2.7 scoped acceptance default deny, identity, RLS and receipt proof complete');
});
