// Two independent PostgreSQL sessions, disposable GitHub CI only.
// No external request, token, hosted database or existing runtime is used.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const cwd=fileURLToPath(new URL('.',import.meta.url));
assert.equal(process.env.CI,'true');
assert.equal(process.env.PGHOST,'127.0.0.1');
assert.equal(process.env.PGDATABASE,'u03_engine_test');
assert.equal(process.env.PGUSER,'postgres');
const env={...process.env};
delete env.PGSERVICE; delete env.PGSERVICEFILE;
const args=['-X','-qAt','-v','ON_ERROR_STOP=1'];
function run(sql,ok=true){
 const r=spawnSync('psql',args,{cwd,env,input:sql,encoding:'utf8',timeout:15000});
 assert.equal(r.error,undefined,r.error?.message);
 if(ok)assert.equal(r.status,0,r.stderr);
 return r;
}
const setup=readFileSync(new URL('./u03-engine-authority-prototype.sql',import.meta.url),'utf8').split('SET LOCAL ROLE service_role;')[0];
assert.ok(setup.includes('u03-engine-fence-candidate.sql'));
run(setup+'\nCOMMIT;\n');
const v='8a8ad166-0317-4597-8be6-e43fb46b4d1b',a='b4027369-5abf-4ac1-ab24-862334fae892';
const lease='11111111-2222-4333-8444-555555555555';
const f="SELECT shopee_engine_private.lock_effect_scope('"+v+"',531736366,2047685,'legacy',0,'"+lease+"',NULL);";
const transition=(account,shop)=>"INSERT INTO shopee_engine_private.transitions(channel_account_id,generation,shop_id,partner_id,from_mode,to_mode,request_id,authorized_by,evidence_ref) VALUES ('"+account+"',1,"+shop+",2047685,'legacy','transitioning',gen_random_uuid(),'cccccccc-cccc-4ccc-8ccc-cccccccccccc','fixture/concurrency');";
run("UPDATE public.shopee_cycle_state SET lease_id='"+lease+"',lease_expires_at=clock_timestamp()+interval '5 minutes' WHERE channel_account_id='"+v+"';");
const holder=spawn('psql',args,{cwd,env,stdio:['pipe','pipe','pipe']});
let output='',errors='';
holder.stdout.on('data',b=>{output+=b.toString();});
holder.stderr.on('data',b=>{errors+=b.toString();});
const closed=new Promise(resolve=>holder.once('close',resolve));
try{
 holder.stdin.write('BEGIN;\n'+f+'\n\\echo LOCK_HELD\n');
 const deadline=Date.now()+10000;
 while(!output.includes('LOCK_HELD')&&Date.now()<deadline&&holder.exitCode===null)
  await new Promise(resolve=>setTimeout(resolve,30));
 assert.match(output,/^t$/m,errors);
 assert.match(output,/LOCK_HELD/,errors);
 // Same account cannot transition while effect transaction holds its fence.
 const blocked=run("SET lock_timeout='500ms';\n"+transition(v,531736366),false);
 assert.notEqual(blocked.status,0);
 assert.match(blocked.stderr,/lock timeout/);
 // A distinct account remains independent, not a global mutex.
 run("SET lock_timeout='1s';\n"+transition(a,1156446003));
 holder.stdin.end('COMMIT;\n');
 assert.equal(await closed,0,errors);
 run(transition(v,531736366));
 assert.equal(run(f).stdout.trim(),'f');
 assert.equal(run("SELECT count(*) FROM shopee_engine_private.transitions;").stdout.trim(),'2');
 console.log('U03.2: independent sessions proved same-account serialization and cross-account isolation.');
} finally {
 if(holder.exitCode===null){holder.stdin.destroy();holder.kill();await closed;}
}
