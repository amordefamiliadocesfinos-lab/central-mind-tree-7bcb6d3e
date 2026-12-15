// Run only on a disposable local cluster with pg on NODE_PATH.
const {Pool}=require('pg');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const config={host:'127.0.0.1',port:55582,user:'postgres',database:'postgres',max:16};
const admin=new Pool(config);
const database='sho12_'+Date.now();
const pool=new Pool({...config,database});
async function run(){
 await admin.query('create database '+database);
 for(const path of ['tests/sql/cycle-fixture.sql','../../supabase/migrations/20261016220000_shopee_shipping_document_idempotency.sql','../../supabase/migrations/20261020225826_shopee_minimum_cycle_state.sql']){
    const sql=readFileSync(path,'utf8');
  for(const stmt of sql.match(/^CREATE ROLE .*;/gm)??[]){
   try{await pool.query(stmt)}catch(e){if(e.code!=='42710')throw e}
  }
  await pool.query(sql.replace(/^CREATE ROLE .*;/gm,''));
 }
 const account='8a8ad166-0317-4597-8be6-e43fb46b4d1b';
 const race=async sql=>Promise.all(Array.from({length:16},async()=>(
  await pool.query('select public.'+sql+' as r',[account])).rows[0].r));
 const leases=await race('acquire_shopee_cycle($1)');
 assert.equal(leases.filter(x=>x.status==='acquired').length,1);
 assert.equal(leases.filter(x=>x.status==='busy').length,15);
 const old=leases.find(x=>x.lease_id).lease_id;
 await pool.query("update shopee_cycle_state set lease_expires_at=now()-interval '1 second'");
 assert.equal((await race('acquire_shopee_cycle($1)')).filter(x=>x.status==='acquired').length,1);
 const stale=await pool.query("select finish_shopee_cycle($1,$2,null,null,'pending','pending') as r",[account,old]);
 assert.equal(stale.rows[0].r.status,'stale_lease');
 const claims=await race("claim_shopee_shipping_document($1,531736366,'SYNTHETIC001','PKG1','NORMAL_AIR_WAYBILL',repeat('a',64))");
 assert.equal(claims.filter(x=>x.fresh).length,1);
 assert.equal((await pool.query('select * from shopee_shipping_document_attempts')).rowCount,1);
 const resolve=()=>pool.query("select resolve_shopee_shipping_document($1,repeat('a',64),'succeeded') as r",[claims.find(x=>x.fresh).attempt_id]);
 await resolve();
 assert.equal((await resolve()).rows[0].r.status,'already_resolved');
 await pool.query(readFileSync('../../supabase/migrations/20261015233000_shopee_shipping_arrangement_idempotency.sql','utf8'));
 await pool.query(`alter table orders add status text,add operational_status text;
 alter table order_documents add storage_bucket text,add storage_path text,add mime_type text,add file_size bigint;
 create schema storage;
 create table storage.objects(bucket_id text,name text,metadata jsonb);
 create table storage.buckets(id text,public boolean);
 insert into shopee_cycle_orders(channel_account_id,order_sn,state,last_code)
 select channel_account_id,order_number,'blocked','worker_lost_requires_review' from orders;
 insert into order_documents(id,order_id,document_type,storage_bucket,storage_path,mime_type,file_size)
 select gen_random_uuid(),id,'shipping_label','shopee-labels',id::text||'/shopee-test.pdf','application/pdf',42 from orders;
 insert into storage.buckets values('shopee-labels',false);
 insert into storage.objects select storage_bucket,storage_path,'{"size":42}' from order_documents;`);
 const report=await pool.query(readFileSync('sql/SHO_F12_INVENTARIO_12.sql','utf8'));
 assert.equal(report[3].rows[0].triagem,'conferir_hash_pacote_e_conclusao');
 console.log('16 contenders, one lease per generation, stale fenced, one claim, replay confirmed');
}
run().catch(e=>{console.error(e.message);process.exitCode=1}).finally(async()=>{await pool.end();await admin.end()});
