// R01 migration regression. Dedicated disposable DB, no hosted connection or Shopee transport.
import assert from 'node:assert/strict';
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const exec=promisify(execFile);
assert.equal(process.env.PGDATABASE,'p4_shopee_writer_disposable');
assert.equal(process.env.PGHOST,'127.0.0.1');
assert.ok(!process.env.PGSERVICE&&!process.env.PGSERVICEFILE&&!process.env.PGHOSTADDR);
const cwd=fileURLToPath(new URL('.',import.meta.url));
const flags=['-X','-q','-v','ON_ERROR_STOP=1','-A','-t'];
const query=sql=>execFileSync('psql',[...flags,'-c',sql],{encoding:'utf8'}).trim();
const proof=readFileSync(new URL('u03-engine-consolidated-proof.sql',import.meta.url),'utf8').replaceAll("\r\n","\n");
const start=proof.indexOf('\nDO $r1133$\n');
const end=proof.indexOf(" UPDATE public.shopee_cycle_observations SET response_received_at=clock_timestamp()-interval '35 seconds'",start);
assert.ok(start>0&&end>start);
execFileSync('psql',flags,{cwd,input:proof.slice(0,end)+'\nEND $r1133$;\nCOMMIT;\n',stdio:['pipe','pipe','pipe']});
const a='d26c7a30-aa4a-4441-8012-600d70453689',sn='R1133SHIP01';
const l=query("SELECT lease_id FROM public.shopee_cycle_state WHERE channel_account_id='"+a+"'");
assert.match(l,/^[0-9a-f-]{36}$/);
const candidate="SELECT public.read_shopee_cycle_inspection('"+a+"','"+l+"',2) IS NOT NULL";
const queue=state=>"UPDATE public.shopee_cycle_orders SET state='"+state+"' WHERE channel_account_id='"+a+"' AND order_sn='"+sn+"'";
const refresh=()=>query("UPDATE public.shopee_cycle_observations SET response_received_at=clock_timestamp(),recorded_at=clock_timestamp() WHERE channel_account_id='"+a+"' AND lease_id='"+l+"'");
async function waitSleeping(name){
 for(let i=0;i<100;i++){
  if(query("SELECT count(*) FROM pg_stat_activity WHERE application_name='"+name+"' AND wait_event='PgSleep'")==='1')return;
  await new Promise(r=>setTimeout(r,20));
 }
 throw Error('reader did not reach independent-session barrier');
}
async function race(name,mutation){
 refresh();
 const reader=exec('psql',[...flags,'-c','SET ROLE service_role','-c','BEGIN ISOLATION LEVEL READ COMMITTED','-c',candidate,'-c','SELECT pg_sleep(3)','-c',candidate,'-c','COMMIT'],{env:{...process.env,PGAPPNAME:name}});
 try{
  await waitSleeping(name);
  query(mutation);
 } finally {
  const {stdout}=await reader;
  assert.deepEqual(stdout.split(/\r?\n/).map(s=>s.trim()).filter(s=>s==='t'||s==='f'),['t','f']);
 }
}
await race('r01_queue_reader',queue('blocked'));
query(queue('pending'));
await race('r01_lease_reader',"UPDATE public.shopee_cycle_state SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE channel_account_id='"+a+"'");
query("UPDATE public.shopee_cycle_state SET lease_expires_at=clock_timestamp()+interval '60 seconds' WHERE channel_account_id='"+a+"'");
// Regression for the reproduced stale queue exposure (3a75d58).
// Inject a deterministic barrier after the first receipt read, then
// verify the corrected candidate rejects the changed context.
const original=query("SELECT pg_get_functiondef('public.read_shopee_cycle_inspection(uuid,uuid,integer)'::regprocedure)");
const needle=" e:=public.read_shopee_cycle_observation(a,l,rev,'intake');";
assert.ok(original.includes(needle));
const instrumented=original.replace(needle,needle+"\n PERFORM pg_catalog.pg_sleep(3);");
async function insideRace(name,mutation,restore){
 query(instrumented);
 refresh();
 const inside=exec('psql',[...flags,'-c','SET ROLE service_role','-c',candidate],{env:{...process.env,PGAPPNAME:name}});
 try{
  await waitSleeping(name);
  query(mutation);
  const {stdout}=await inside;
  assert.equal(stdout.trim(),'f',name+' must refuse changed context');
 }finally{
  await inside.catch(()=>{});
  query(original);
  if(restore)query(restore);
 }
 refresh();
 assert.equal(query('SET ROLE service_role; '+candidate),'t','valid context must remain admitted');
}
await insideRace('r01_inside_queue',queue('blocked'),queue('pending'));
await insideRace('r01_inside_receipt',
 "UPDATE public.shopee_cycle_observations SET response_received_at=clock_timestamp(),recorded_at=clock_timestamp() WHERE channel_account_id='"+a+"' AND lease_id='"+l+"'");
console.log('SHO_F12_R01_INTRACALL_DRIFT_REGRESSION_PASS: queue and receipt changes rejected; valid context preserved');
await race('r01_policy_reader',"SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false); SET ROLE authenticated; SELECT public.append_shopee_cycle_policy_revision('"+a+"',2,gen_random_uuid(),'pause',NULL,'fixture/r01-pause')");
console.log('SHO_F12_R01_INDEPENDENT_SESSIONS_PASS: blocked candidate, expired lease and policy pause rejected at next inspection');
