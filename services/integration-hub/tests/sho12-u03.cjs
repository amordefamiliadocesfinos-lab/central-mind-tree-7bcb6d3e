// Dedicated local PostgreSQL only. Never connects to a hosted database.
const {Pool}=require('pg');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const concurrent=process.argv.includes('--concurrent');
const config={host:'127.0.0.1',port:concurrent?55583:55582,user:'postgres',database:'postgres',max:16};
const database='p4_shopee_writer_disposable';
const admin=new Pool(config),pool=new Pool({...config,database});
function expand(file,source=fs.readFileSync(file,'utf8')){
 return source.replaceAll('\r','').replace(/^\\ir ([^\r\n]+)/gm,(_,name)=>expand(path.resolve(path.dirname(file),name.trim()))+'\n;')
  .replace(/^\\(?:set|echo) .*$/gm,'').replace(/^CREATE ROLE (anon|authenticated|service_role) .*$/gm,'');
}
async function run(){
 const marker='sho12_local_fixture';
 for(const role of ['anon','authenticated','service_role']){
  if(!(await admin.query('select 1 from pg_roles where rolname=$1',[role])).rowCount)
   await admin.query('create role '+role+' nologin'+(role==='service_role'?' bypassrls':''));
 }
 const db=await admin.query("select shobj_description(oid,'pg_database') as tag from pg_database where datname=$1",[database]);
 if(!db.rowCount){
  await admin.query('CREATE DATABASE '+database);
  await admin.query("COMMENT ON DATABASE "+database+" IS '"+marker+"'");
 }else assert.equal(db.rows[0].tag,marker);
 const client=await pool.connect();
 async function exec(sql){
  try{return await client.query(sql)}catch(e){console.error(e.message,e.where,sql.slice(Math.max(0,e.position-90),Number(e.position)+100));throw e}
 }
 try{
  const proof='tests/sql/u03-engine-consolidated-proof.sql';
  const base=expand('../../supabase/tests/p4_shopee_writer_fixture_disposable.sql');
  const script=fs.readFileSync(proof,'utf8');
  await exec('BEGIN;\n'+base+'\n'+expand(proof,script.replace(/^BEGIN;$/m,'')));
  console.log('U03 through 0070 passed');
  const prefix=script.split('SAVEPOINT r113;')[0].replace(/^BEGIN;$/m,'');
  await exec('BEGIN;\n'+base+'\n'+expand(proof,prefix));
  for(const tag of ['0061','0065','0067','0069','0070','0072']){
   const dir='../../drizzle/migrations/';
   await exec(expand(dir+fs.readdirSync(dir).find(f=>f.startsWith(tag+'_'))));
  }
  if(process.argv.includes('--load')){
   const index=fs.readFileSync('../../supabase/migrations/20261006153000_shopee_sandbox_oauth_foundation.sql','utf8')
    .match(/create unique index if not exists marketplace_raw_snapshots_idempotency_uidx[^;]+;/i)[0];
   await exec(index);
   await exec('CREATE TEMP TABLE timings(ms double precision); CREATE TEMP TABLE results(volume int,rounds int,counts int[],elapsed numeric,percentiles float8[])');
   for(const volume of [100,400,1000,2000]){
    await exec('SAVEPOINT loadcase');
    await exec("SET LOCAL fixture.volume='"+volume+"'");
    await exec(expand('tests/sql/sho12-load.sql'));
    console.log(JSON.stringify((await exec('TABLE results')).rows[0]));
    await exec('ROLLBACK TO loadcase');
   }
  }
  for(const file of ['SHO_F12_CATALOGO.sql','SHO_F12_RECUPERACAO_0072.sql']){
   await exec(fs.readFileSync('sql/'+file,'utf8').replace('BEGIN READ ONLY;','').replace('ROLLBACK;',''));
  }
  await exec('SAVEPOINT history');
  await exec(expand('tests/sql/sho12-recovery.sql'));
  await exec('ROLLBACK TO history');
  console.log('78 synthetic: 58 resumed once, 20 preserved');
  const setup=script.split('SAVEPOINT r1133;')[1].split('UPDATE public.shopee_cycle_observations SET response_received_at=clock_timestamp()-interval \'49 seconds\'')[0];
  assert.ok(setup.endsWith(' ')||setup.endsWith('\n'));
  // 0070 intentionally waits 60s for ordinary demand. Age only the new
  // synthetic row; retain the original 0067 proof and all lease assertions.
  const ready=setup.replace("order_sn,state) VALUES(a,sn,'pending')",
   "order_sn,state,last_checked_at) VALUES(a,sn,'pending',clock_timestamp()-interval '90 seconds')");
  assert.notEqual(ready,setup);
  await exec(expand(proof,ready)+'END $r1133$;');
  await exec("INSERT INTO public.orders(channel_account_id,order_number,channel,sale_origin,status,operational_status) VALUES('d26c7a30-aa4a-4441-8012-600d70453689','R1133SHIP01','shopee','shopee_open_platform','pendente','todo')");
  await exec('SET LOCAL ROLE service_role');
  await proveEffects(client);
  if(concurrent){await exec('COMMIT');await race(client)}
 }finally{await client.query('ROLLBACK');client.release()}
}
run().catch(e=>{console.error(e.stack);process.exitCode=1}).finally(async()=>{await pool.end();await admin.end()});

async function proveEffects(client){
 const {executeD11BridgeAction}=await import('../../../supabase/functions/integration-core-bridge/d11-bridge.mjs');
 const {executeU03Action}=await import('../../../supabase/functions/integration-core-bridge/u03-engine-bridge.mjs');
 const {createD11BridgeAdapters}=await import('../src/shopee-d11-bridge-adapter.mjs');
 const q=async(sql,args)=>(await client.query(sql,args)).rows[0];
 const core={rpc:async(name,args)=>{
  assert.match(name,/^[a-z_0-9]+$/);
  const keys=Object.keys(args);
  const params=keys.map((k,i)=>{assert.match(k,/^[a-z_]+$/);return k+'=> $'+(i+1)});
  const {data}=await q('select public.'+name+'('+params.join(',')+') data',Object.values(args));
  return {data};
 }};
 const obs=await q("select * from shopee_cycle_observations where order_sn='R1133SHIP01'");
 const pin={accountId:obs.channel_account_id,leaseId:obs.lease_id,revision:2,observationId:obs.id,
  effect:'ship',orderSn:obs.order_sn,shopId:Number(obs.shop_id),packageNumber:'PKG1',requestHash:'a'.repeat(64)};
 for(const evidence of ['acknowledged','before_transport','negative_response','transport_unknown']){
  await client.query('savepoint fault');
  let losses=0;
  const call=async({action,data})=>{
   const execute=action.startsWith('shopee.u03.')?executeU03Action:executeD11BridgeAction;
   const r=await execute(core,{action,...data},{enabled:true,universalAdmission:true,effectEnabled:true});
   if(action.endsWith('.resolve')&&r.status===200&&losses++===0)throw new DOMException('fixture','TimeoutError');
   return {status:r.status,ok:r.status===200,requestId:'fixture',payload:{...r.body,request_id:'fixture'}};
  };
  const adapters=createD11BridgeAdapters({enabled:true,getEnv:()=> 'true',call});
  const claim=await adapters.claimEffect(pin);
  assert.ok(claim?.fresh,'claim not admitted');
  assert.equal(await adapters.claimEffect(pin),null);
  const p={...pin,evidence,attemptId:claim.attempt_id,outcome:evidence==='acknowledged'?'succeeded':'uncertain',remainingMs:3500};
  assert.equal(await adapters.resolveEffect({...p,leaseId:obs.id}),null);
  assert.equal((await adapters.resolveEffect(p))?.status,'already_resolved');
  assert.equal(losses,2);
  assert.equal((await q('select d11_evidence from shopee_shipping_arrangement_attempts where id=$1',[p.attemptId])).d11_evidence,evidence);
  await client.query('SET CONSTRAINTS ALL IMMEDIATE');
  if(evidence==='acknowledged'){
   await client.query('SAVEPOINT shipment');
   await provePdf(client,adapters,pin);
   await client.query('ROLLBACK TO shipment');
  }
  const missing={attemptId:p.attemptId,effect:p.effect,evidence};
  const finish=()=>adapters.finishPreflight(pin,'d11_effect_requires_review',4000,missing);
  assert.equal((await finish())?.status,'finished');
  assert.equal(await finish(),null);
  const row=await q('select * from shopee_cycle_orders where confirmation_missing_attempt=$1',[p.attemptId]);
  assert.equal(row.state,'blocked');
  assert.equal(row.confirmation_missing_evidence,evidence);
  const acquired=await q('select public.acquire_shopee_engine_recovering($1) r',[pin.accountId]);
  assert.equal(acquired.r.status,'acquired');
  const next=await q('select state from shopee_cycle_orders where confirmation_missing_attempt=$1',[p.attemptId]);
  assert.equal(next.state,evidence==='acknowledged'?'pending':'blocked');
  await client.query('rollback to fault');
 }
 console.log('4 evidence classes, U03 claim + Edge + SQL replay after simulated lost reply');
}

// Use --concurrent only on a fresh dedicated cluster. Keep its fixtures
// committed so independent backends see the same account and observation.
async function race(client){
 const obs=(await client.query("select * from shopee_cycle_observations where order_sn='R1133SHIP01'")).rows[0];
 const peers=await Promise.all(Array.from({length:12},()=>pool.connect()));
 try{
  await Promise.all(peers.map(c=>c.query("SET ROLE service_role; SET request.jwt.claims='{\"role\":\"service_role\"}'")));
  const all=async(sql,p)=>Promise.all(peers.map(async c=>(await c.query(sql,p)).rows[0].r));
  const a=obs.channel_account_id,l=obs.lease_id;
  const claims=await all("select public.claim_shopee_engine_effect($1,$2,2,$3,2047685,(public.read_shopee_engine_scope($1)->>'generation')::int,'ship','R1133SHIP01','PKG1',repeat('a',64),$4) r",[a,l,obs.shop_id,obs.id]);
  assert.equal(claims.filter(x=>x.fresh===true).length,1,JSON.stringify(claims));
  const attempt=claims.find(x=>x.fresh).attempt_id;
  const replies=await all("select public.resolve_shopee_d11_evidenced($1,$2,2,$3,'ship',$4,repeat('a',64),'succeeded','acknowledged') r",[a,l,obs.id,attempt]);
  assert.equal(replies.filter(x=>x.status==='resolved').length,1);
  assert.equal(replies.filter(x=>x.status==='already_resolved').length,11);
  await client.query("update shopee_cycle_state set lease_expires_at=now()-interval '1 second' where channel_account_id=$1",[a]);
  const leases=await all('select public.acquire_shopee_engine_recovering($1) r',[a]);
  assert.equal(leases.filter(x=>x.status==='acquired').length,1);
  assert.equal(leases.filter(x=>x.status==='busy').length,11);
  const stale=await all("select public.finish_shopee_d11_preflight($1,$2,2,'R1133SHIP01','d11_effect_pending') r",[a,l]);
  assert.ok(stale.every(r=>r.status==='stale_lease'));
  const row=(await client.query("select * from shopee_cycle_orders where order_sn='R1133SHIP01'")).rows[0];
  assert.equal(row.state,'blocked');
  console.log('12 SQL sessions: 1 fresh U03 claim, 1 resolution, 11 replays, 1 new lease, stale rejected, prior claim quarantined');
 }finally{for(const c of peers)c.release()}
}

// Existing synthetic imported order. Only the external statuses, elapsed
// provider wait and delayed document metadata are injected by the fixture.
async function provePdf(client,adapters,pin){
 const {accountId:a,orderSn:sn,shopId:shop}=pin;
 const query=async(sql,args)=>(await client.query(sql,args)).rows[0];
 assert.equal((await adapters.finishPreflight(pin,'d11_effect_pending',4000))?.status,'finished');
 await client.query('RESET ROLE');
 await client.query(`ALTER TABLE order_documents ADD COLUMN IF NOT EXISTS source text,
 ADD COLUMN IF NOT EXISTS storage_bucket text, ADD COLUMN IF NOT EXISTS storage_path text,
 ADD COLUMN IF NOT EXISTS mime_type text, ADD COLUMN IF NOT EXISTS file_size bigint,
 ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
 GRANT UPDATE(id) ON public.orders TO service_role;
 GRANT SELECT ON order_documents TO service_role`);
 const acquire=async()=>{
  // Isolate the processing turn. Actual intervening discovery is tested in sho12-load.
  await client.query('RESET ROLE');
  await client.query('UPDATE shopee_cycle_state SET d11_next_discovery=false WHERE channel_account_id=$1',[a]);
  await client.query('SET LOCAL ROLE service_role');
  return adapters.acquirePreflight(a);
 };
 const observe=async(i)=>{
  const lease=await acquire();
  assert.equal(lease?.candidate_order_sn,sn);
  const hash=String(i).repeat(64);
  await client.query('RESET ROLE');
  const row=await query(`WITH raw AS (
   INSERT INTO marketplace_raw_snapshots(channel_account_id,source,environment,external_entity_type,endpoint,
   external_entity_id,payload_hash,observed_at,payload)
   SELECT $1,'shopee_open_platform','live','order','/api/v2/order/get_order_detail',$2,$3,clock_timestamp(),
    jsonb_build_object('response',jsonb_build_object('order_list',jsonb_build_array(jsonb_build_object(
     'order_sn',$2::text,'order_status','PROCESSED','create_time',floor(extract(epoch FROM clock_timestamp()))::bigint-2,
     'split_up',false,'package_list',jsonb_build_array(jsonb_build_object('package_number','PKG1',
     'logistics_status','LOGISTICS_REQUEST_CREATED'))))))
   RETURNING payload,observed_at
  ) SELECT record_shopee_cycle_observation($1,$4,2,$5,$2,$3,payload,$6,observed_at,clock_timestamp()) r FROM raw`,
   [a,sn,hash,lease.lease_id,shop,'fixture_doc_'+i]);
  assert.equal(row.r.status,'observation_recorded',JSON.stringify(row));
  await client.query('SET LOCAL ROLE service_role');
  return {...pin,leaseId:lease.lease_id,observationId:row.r.observation_id,effect:'label',requestHash:'b'.repeat(64)};
 };
 const label=await observe(1);
 const probe=p=>adapters.tryFinishAvailable({...p,remainingMs:4000});
 assert.equal((await probe(label)).status,'refused');
 await client.query('SET CONSTRAINTS ALL DEFERRED');
 const claim=await adapters.claimEffect(label);
 assert.ok(claim?.fresh,'label claim');
 await client.query('SET CONSTRAINTS ALL IMMEDIATE');
 const r=await adapters.resolveEffect({...label,remainingMs:3000,attemptId:claim.attempt_id,outcome:'succeeded',evidence:'acknowledged'});
 assert.equal(r?.state,'succeeded');
 assert.equal((await adapters.finishPreflight(label,'d11_effect_pending',3000))?.status,'finished');
 const early=await acquire();
 assert.equal(early.candidate_order_sn,null);
 assert.equal((await adapters.finishPreflight({...pin,leaseId:early.lease_id,orderSn:null},'d11_preflight_no_candidate',3000))?.status,'finished');
 await client.query('RESET ROLE');
 await client.query("UPDATE shopee_cycle_orders SET last_checked_at=clock_timestamp()-interval '61 seconds' WHERE channel_account_id=$1 AND order_sn=$2",[a,sn]);
 await client.query(`INSERT INTO order_documents(id,order_id,document_type,source,storage_bucket,storage_path,mime_type,file_size)
 SELECT gen_random_uuid(),id,'shipping_label','shopee_open_platform','shopee-labels',
 id::text||'/shopee-'||encode(sha256(convert_to(channel_account_id::text||':'||$3::text||':'||order_number||':PKG1','UTF8')),'hex')||'.pdf',
 'application/pdf',1024 FROM orders WHERE channel_account_id=$1 AND order_number=$2`,[a,sn,shop]);
 const final=await observe(2);
 assert.equal((await probe(final)).status,'finished');
 assert.equal((await probe(final)).status,'refused');
 assert.equal((await query('select state from shopee_cycle_orders where channel_account_id=$1 and order_sn=$2',[a,sn])).state,'complete');
 await client.query('RESET ROLE');
 const report=await client.query(fs.readFileSync('sql/SHO_F12_JOURNEY_LATENCY_READONLY.sql','utf8'));
 assert.equal(report.rows.reduce((n,r)=>n+Number(r.full_journeys),0),1);
 await client.query('SET LOCAL ROLE service_role');
 for(const type of ['arrangement','document']){
  const count=await query('select count(*)::int n from shopee_shipping_'+type+'_attempts where channel_account_id=$1 and order_sn=$2',[a,sn]);
  assert.equal(count.n,1);
 }
 console.log('U03: ship, task, early turn withheld, late PDF metadata, conditional finish, stale refused');
}
