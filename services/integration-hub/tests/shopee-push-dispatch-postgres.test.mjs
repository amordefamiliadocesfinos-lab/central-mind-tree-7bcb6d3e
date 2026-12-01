import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
test('E2.4 dispatch concurrency, rotation, fencing and recovery (disposable)',{skip:process.env.SHOPEE_PUSH_DISPATCH_TEST!=='1',timeout:60000},async()=>{
 assert.equal(process.env.PGHOST,'127.0.0.1');assert.equal(process.env.PGDATABASE,'push_e24_disposable');assert.equal(process.env.PGUSER,'postgres');
 for(const k of ['PGSERVICE','PGSERVICEFILE','PGHOSTADDR'])assert.ok(!process.env[k]);
 const args=['-X','-v','ON_ERROR_STOP=1','-Atq'];
 function q(sql,ok=true){const r=spawnSync('psql',args,{input:sql,encoding:'utf8',timeout:10000});assert.equal(r.error,undefined);if(ok)assert.equal(r.status,0,r.stderr);else assert.notEqual(r.status,0);return r.stdout.trim();}
 function session(sql){const p=spawn('psql',args,{stdio:['pipe','pipe','pipe']});let out='',err='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>err+=x);const done=new Promise((resolve,reject)=>{p.on('error',reject);p.on('close',status=>resolve({status,out,err}));});p.stdin.end(sql);return {p,done};}
 q("DO $$ BEGIN IF to_regclass('public.channel_accounts') IS NOT NULL OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='shopee_push_private') THEN RAISE EXCEPTION 'not fresh'; END IF; END $$;");
 q("DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF; END $$;");
 const id=n=>'00000000-0000-4000-8000-000000000'+n;
 q("CREATE TABLE public.channel_accounts(id uuid PRIMARY KEY,is_active boolean NOT NULL); CREATE TABLE public.shopee_oauth_connections(channel_account_id uuid,environment text,partner_id bigint,shop_id bigint);");
 for(const n of [101,102,103])q("INSERT INTO public.channel_accounts VALUES('"+id(n)+"',true); INSERT INTO public.shopee_oauth_connections VALUES('"+id(n)+"','live',99,"+n+");");
 for(const file of ['E2_3_SHOPEE_PUSH_INBOX_OUTBOX_UNAPPLIED.sql','E2_4_SHOPEE_PUSH_DISPATCH_UNAPPLIED.sql'])q(readFileSync(new URL('../../../supabase/proposals/'+file,import.meta.url),'utf8'));
 function add(shop,order){const k=createHash('sha256').update(JSON.stringify(['shopee-order-status-v1',99,shop,order,'READY_TO_SHIP',100])).digest('hex');q("SELECT shopee_push_private.accept_order_status('"+k+"',99,"+shop+",'"+order+"','READY_TO_SHIP',100,101);");return k;}
 const a1=add(101,'FIXTURE1'),a2=add(101,'FIXTURE2'),b1=add(102,'FIXTURE3'),c1=add(103,'FIXTURE4');
 q("UPDATE public.channel_accounts SET is_active=false WHERE id='"+id(103)+"';");
 q("INSERT INTO shopee_push_private.dispatch_account(account_id) SELECT id FROM public.channel_accounts;");
 const claim=()=>JSON.parse(q("SELECT coalesce(shopee_push_private.claim_dispatch(),'null'::jsonb);"));
 const finish=(k,g,o)=>q("SELECT shopee_push_private.finish_dispatch('"+k+"',"+g+",'"+o+"');");
 const due=()=>q("UPDATE shopee_push_private.dispatch_account SET next_dispatch_at=clock_timestamp()-interval '1 second';");
 const expire=k=>q("UPDATE shopee_push_private.outbox SET lease_until=clock_timestamp()-interval '1 second' WHERE event_key='"+k+"';");
 for(const role of ['anon','authenticated','service_role']){q('SET ROLE '+role+'; SELECT shopee_push_private.claim_dispatch();',false);q('SET ROLE '+role+'; SELECT shopee_push_private.finish_dispatch(\''+a1+'\',1,\'accepted\');',false);}
 q("BEGIN ISOLATION LEVEL REPEATABLE READ; SELECT shopee_push_private.claim_dispatch();",false);
 // Lock account A in an independent transaction, with claim uncommitted.
 const s=session("SET application_name='push_e24_a'; BEGIN; SELECT shopee_push_private.claim_dispatch(); SELECT pg_sleep(4); COMMIT;");
 let first,second;
 try{
  let seen=false;for(let i=0;i<80;i++){if(q("SELECT count(*) FROM pg_stat_activity WHERE application_name='push_e24_a' AND wait_event='PgSleep';")==='1'){seen=true;break;}await new Promise(r=>setTimeout(r,40));}assert.ok(seen);
  second=claim();assert.equal(second.eventKey,b1);assert.equal(claim(),null);
  const r=await s.done;assert.equal(r.status,0,r.err);first=JSON.parse(r.out.trim());assert.equal(first.eventKey,a1);
 }finally{s.p.kill();}
 assert.equal(q("SELECT count(*) FROM shopee_push_private.outbox WHERE dispatch_state='leased';"),'2');
 assert.equal(finish(b1,second.generation,'accepted'),'t');assert.equal(finish(b1,second.generation,'accepted'),'f');
 due();assert.equal(claim(),null); // A still leased; C inactive.
 expire(a1);assert.equal(finish(a1,first.generation,'accepted'),'f');
 const recovered=claim();assert.equal(recovered.eventKey,a1);assert.equal(recovered.generation,first.generation+1);
 assert.equal(finish(a1,first.generation,'accepted'),'f');assert.equal(finish(a1,recovered.generation,'retry'),'t');
 assert.equal(q("SELECT (available_at>clock_timestamp()+interval '5 seconds')::text FROM shopee_push_private.outbox WHERE event_key='"+a1+"';"),'true');
 due();const next=claim();assert.equal(next.eventKey,a2);assert.equal(finish(a2,next.generation,'accepted'),'t');
 q("UPDATE shopee_push_private.outbox SET available_at=clock_timestamp()-interval '1 second',attempt_count=7 WHERE event_key='"+a1+"';");
 due();const last=claim();assert.equal(last.eventKey,a1);assert.equal(last.attempt,8);expire(a1);due();assert.equal(claim(),null);
 assert.equal(q("SELECT dispatch_state FROM shopee_push_private.outbox WHERE event_key='"+a1+"';"),'review');
 assert.equal(q("SELECT dispatch_state FROM shopee_push_private.outbox WHERE event_key='"+c1+"';"),'pending');
 // Rollback does not consume the candidate.
 q("UPDATE public.channel_accounts SET is_active=true WHERE id='"+id(103)+"';");
 q("BEGIN; SELECT shopee_push_private.claim_dispatch(); ROLLBACK;");
 assert.equal(q("SELECT attempt_count FROM shopee_push_private.outbox WHERE event_key='"+c1+"';"),'0');
 assert.equal(claim().eventKey,c1);
 console.log('E2.4 disposable dispatch concurrency and fencing proof complete');
});
