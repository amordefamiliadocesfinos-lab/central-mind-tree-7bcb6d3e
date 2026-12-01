import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const sqlPath=new URL('../../../supabase/proposals/E2_3_SHOPEE_PUSH_INBOX_OUTBOX_UNAPPLIED.sql',import.meta.url);
// Explicit opt-in only in disposable CI. Never connect to hosted Core.
test('E2.3 PostgreSQL atomicity, ACL and independent sessions', {skip:process.env.SHOPEE_PUSH_DISPOSABLE_TEST!=='1',timeout:60000},async()=>{
 assert.equal(process.env.PGHOST,'127.0.0.1');
 assert.equal(process.env.PGDATABASE,'push_e23_disposable');
 assert.equal(process.env.PGUSER,'postgres');
 for(const k of ['PGSERVICE','PGSERVICEFILE','PGHOSTADDR'])assert.ok(!process.env[k]);
 const args=['-X','-v','ON_ERROR_STOP=1','-Atq'];
 function query(sql,ok=true){
  const r=spawnSync('psql',args,{input:sql,encoding:'utf8',timeout:10000});
  assert.equal(r.error,undefined); if(ok)assert.equal(r.status,0,r.stderr);else assert.notEqual(r.status,0);
  return r.stdout.trim();
 }
 function session(sql){
  const child=spawn('psql',args,{stdio:['pipe','pipe','pipe']});
  let out='',err='';child.stdout.on('data',x=>out+=x);child.stderr.on('data',x=>err+=x);
  const done=new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',status=>resolve({status,out,err}));});
  child.stdin.end(sql);return {child,done};
 }
 const hash=(shop,order,status,update)=>createHash('sha256').update(JSON.stringify(['shopee-order-status-v1',99,shop,order,status,update])).digest('hex');
 const call=(shop=101,order='FIXTURE1',status='READY_TO_SHIP',update=100,delivery=101,key=hash(shop,order,status,update),partner=99)=>"SELECT shopee_push_private.accept_order_status('"+key+"',"+partner+","+shop+",'"+order+"','"+status+"',"+update+","+delivery+")";
 const counts=()=>query("SELECT (SELECT count(*) FROM shopee_push_private.inbox)||':'||(SELECT count(*) FROM shopee_push_private.outbox);");
 query("DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='shopee_push_private') OR to_regclass('public.channel_accounts') IS NOT NULL THEN RAISE EXCEPTION 'not fresh'; END IF; END $$;");
 query("DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF; END $$;");
 query("CREATE TABLE public.channel_accounts(id uuid PRIMARY KEY,is_active boolean NOT NULL); CREATE TABLE public.shopee_oauth_connections(channel_account_id uuid REFERENCES public.channel_accounts(id),environment text,partner_id bigint,shop_id bigint); INSERT INTO public.channel_accounts VALUES('00000000-0000-4000-8000-000000000101',true),('00000000-0000-4000-8000-000000000102',true),('00000000-0000-4000-8000-000000000103',false); INSERT INTO public.shopee_oauth_connections VALUES('00000000-0000-4000-8000-000000000101','live',99,101),('00000000-0000-4000-8000-000000000102','live',99,102),('00000000-0000-4000-8000-000000000103','live',99,103);");
 query(readFileSync(sqlPath,'utf8'));
 assert.equal(counts(),'0:0');
 for(const role of ['anon','authenticated','service_role']){
  assert.equal(query("SELECT has_schema_privilege('"+role+"','shopee_push_private','USAGE');"),'f');
  query('SET ROLE '+role+'; '+call()+';',false);
 }
 assert.equal(query("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='shopee_push_private' AND c.relkind='r' AND c.relrowsecurity;"),'2');
 query('BEGIN; '+call()+'; ROLLBACK;');assert.equal(counts(),'0:0');
 query("CREATE FUNCTION shopee_push_private.fail_outbox() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture failure'; END $$; CREATE TRIGGER fixture_fail BEFORE INSERT ON shopee_push_private.outbox FOR EACH ROW EXECUTE FUNCTION shopee_push_private.fail_outbox();");
 query(call()+';',false);assert.equal(counts(),'0:0');
 query('DROP TRIGGER fixture_fail ON shopee_push_private.outbox;');
 // First transaction holds the uncommitted unique key. Observe actual lock wait in second session.
 const a=session("SET application_name='push_fixture_a'; BEGIN; "+call()+"; SELECT pg_sleep(4); COMMIT;");
 let b;
 try{
  const wait=async condition=>{for(let i=0;i<100;i++){if(condition())return;await new Promise(r=>setTimeout(r,40));}throw Error('expected concurrent state not observed');};
  await wait(()=>query("SELECT count(*) FROM pg_stat_activity WHERE application_name='push_fixture_a' AND wait_event='PgSleep';")==='1');
  b=session("SET application_name='push_fixture_b'; "+call()+";");
  await wait(()=>query("SELECT count(*) FROM pg_stat_activity WHERE application_name='push_fixture_b' AND wait_event_type='Lock';")==='1');
  assert.equal(counts(),'0:0');
  const results=await Promise.all([a.done,b.done]);for(const r of results)assert.equal(r.status,0,r.err);
  assert.match(results[0].out,/"status": "stored"/);assert.match(results[1].out,/"status": "duplicate"/);
 }finally{a.child.kill();b?.child.kill();}
 assert.equal(counts(),'1:1');
 assert.equal(JSON.parse(query(call(101,'FIXTURE1','READY_TO_SHIP',100,999)+';')).status,'duplicate');
 for(const shop of [103,999])query(call(shop)+';',false);
 query(call(101,'FIXTURE1','READY_TO_SHIP',100,101,hash(101,'FIXTURE1','READY_TO_SHIP',100),98)+';',false);
 query(call(101,'FIXTURE1','READY_TO_SHIP',100,101,'a'.repeat(64))+';',false);
 query(call(102,'OTHER','READY_TO_SHIP',100,101,hash(101,'FIXTURE1','READY_TO_SHIP',100))+';',false);
 assert.equal(counts(),'1:1');
 for(const statement of [call(102),call(101,'FIXTURE1','CANCELLED',101,102),call(101,'FIXTURE1','READY_TO_SHIP',99,102)])assert.equal(JSON.parse(query(statement+';')).status,'stored');
 assert.equal(counts(),'4:4');
 query("DELETE FROM shopee_push_private.outbox WHERE event_key='"+hash(101,'FIXTURE1','READY_TO_SHIP',100)+"';");
 query(call()+';',false);
 assert.equal(counts(),'4:3');
 console.log('E2.3 disposable PostgreSQL proof complete');
});
