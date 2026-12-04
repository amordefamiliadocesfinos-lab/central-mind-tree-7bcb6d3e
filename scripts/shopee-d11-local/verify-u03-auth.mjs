// Real local GoTrue/PostgREST only; no hosted project, real shop or secret output.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
const {API_URL:api,ANON_KEY:anon,SERVICE_ROLE_KEY:service,DB_URL:db}=process.env;
assert.equal(api,'http://127.0.0.1:54321');
assert.match(db??'',/^postgresql:\/\/postgres:[^@]+@127\.0\.0\.1:54322\/postgres$/);
assert.ok(anon&&service);
assert.ok(!process.env.SUPABASE_ACCESS_TOKEN&&!process.env.SUPABASE_URL);
const sql=(s)=>{
 const r=spawnSync('psql',[db,'-X','-q','-A','-t','-v','ON_ERROR_STOP=1'],{input:s,encoding:'utf8'});
 if(r.status!==0)throw Error('local SQL fixture failed');
 return r.stdout.trim();
};
async function request(path,key,bearer,body,method='POST'){
 const res=await fetch(api+path,{method,headers:{apikey:key,Authorization:'Bearer '+bearer,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 return {status:res.status,data:await res.json().catch(()=>null)};
}
async function user(label){
 const email='d11-'+label+'-'+crypto.randomUUID()+'@example.invalid', password=crypto.randomBytes(24).toString('base64url');
 const c=await request('/auth/v1/admin/users',service,service,{email,password,email_confirm:true});
 assert.ok(c.status<300&&c.data?.id,'local user creation failed');
 const s=await request('/auth/v1/token?grant_type=password',anon,anon,{email,password});
 assert.ok(s.status<300&&s.data?.access_token,'local sign-in failed');
 const u=await request('/auth/v1/user',anon,s.data.access_token,undefined,'GET');
 assert.equal(u.data?.id,c.data.id);
 return {id:c.data.id,token:s.data.access_token};
}

const a=await user('u03-author'), b=await user('u03-other'), c=await user('u03-inactive');
sql(`INSERT INTO public.app_users VALUES ('${a.id}','${a.id}','Administrador',true),('${b.id}','${b.id}','Administrador',true),('${c.id}','${c.id}','Administrador',false);
INSERT INTO public.app_admin_capabilities(auth_user_id,capability) VALUES ('${a.id}','shopee_manage_cycle_policy'),('${b.id}','provision_users'),('${c.id}','shopee_manage_cycle_policy');`);
for(const role of ['d11_policy_author','u03_refresh_executor','u03_intake_executor']){
 assert.equal(sql("SELECT rolcanlogin OR rolsuper OR rolbypassrls FROM pg_roles WHERE rolname='"+role+"'"),'f');
 assert.equal(sql("SELECT pg_has_role(current_user,'"+role+"','SET') OR pg_has_role(current_user,'"+role+"','USAGE')"),'f');
}
const rpc=(name,token,args={},key=anon)=>request('/rest/v1/rpc/'+name,key,token,args);
const view='read_shopee_engine_admin_accounts';
assert.ok((await rpc(view,anon)).status>=400);
assert.ok((await rpc(view,service,{},service)).status>=400);
for(const u of [b,c])assert.equal((await rpc(view,u.token)).data?.status,'author_refused');
const target='b4027369-5abf-4ac1-ab24-862334fae892';
const read=await rpc(view,a.token);
assert.equal(read.status,200);assert.equal(read.data?.status,'ok');
assert.equal(read.data.accounts.find(x=>x.id===target)?.mode,'legacy');
assert.ok(!JSON.stringify(read.data).includes('ciphertext'));
const begin={p_account:target,p_expected_generation:0,p_request:crypto.randomUUID(),p_evidence:'fixture/u03-real-auth'};
for(const u of [b,c])assert.equal((await rpc('begin_shopee_engine_transition',u.token,begin)).data?.status,'author_refused');
assert.ok((await rpc('begin_shopee_engine_transition',service,begin,service)).status>=400);
const opened=await rpc('begin_shopee_engine_transition',a.token,begin);
assert.equal(opened.status,200);assert.equal(opened.data?.status,'recorded');
assert.equal((await rpc('begin_shopee_engine_transition',a.token,begin)).data?.status,'already_recorded');
assert.equal((await rpc(view,a.token)).data.accounts.find(x=>x.id===target)?.mode,'transitioning');
const final={p_account:target,p_expected_generation:1,p_request:crypto.randomUUID(),p_receipt:null,p_evidence:'fixture/u04-u05-direct'};
const missing=await rpc('finish_shopee_engine_transition',a.token,final);
assert.equal(missing.status,200);assert.equal(missing.data?.status,'policy_cutoff_refused');
const config=JSON.parse(sql('SELECT public.d11_fixture_config()'));
config.history_cutoff=Math.floor(Date.now()/1000)-120;
const configured=await rpc('append_shopee_cycle_policy_revision',a.token,{p_account:target,p_expected_revision:0,p_request:crypto.randomUUID(),p_operation:'configure',p_config:config,p_evidence:'fixture/u04-u05-policy'});
assert.equal(configured.status,200);assert.equal(configured.data?.status,'recorded');
for(const u of [b,c])assert.equal((await rpc('finish_shopee_engine_transition',u.token,final)).data?.status,'author_refused');
assert.ok((await rpc('finish_shopee_engine_transition',service,final,service)).status>=400);
const finished=await rpc('finish_shopee_engine_transition',a.token,final);
assert.equal(finished.status,200);assert.equal(finished.data?.status,'recorded');
assert.equal((await rpc('finish_shopee_engine_transition',a.token,final)).data?.status,'already_recorded');
const row=(await rpc(view,a.token)).data.accounts.find(x=>x.id===target);
assert.equal(row?.mode,'d11');assert.equal(row?.generation,2);
assert.ok(!('cutover_receipt_id' in row));
assert.equal(sql("SELECT count(*) FROM shopee_engine_private.cutover_receipts"),'0');
console.log('SHO_U04_U05_REAL_AUTH_NO_RECEIPT_PASS');
sql(`UPDATE public.app_admin_capabilities SET active=false,revoked_at=now() WHERE auth_user_id='${a.id}';`);
assert.equal((await rpc(view,a.token)).data?.status,'author_refused');
console.log('PASS U03 real local GoTrue/PostgREST: migration ownership, author identity, mode projection, replay, no-receipt finalization and stale JWT revocation');
