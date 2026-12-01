import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createLabPorts} from './crm_p3_connected_ports_LAB_ONLY.mjs';
import {privateInbound,privateRead} from '../candidates/crm_p3_private_adapters_LAB_ONLY.mjs';
const work=process.env.CRM_P2_WORKSPACE;assert.ok(work?.startsWith('/tmp/crm-p2-disposable-'));
const env=Object.fromEntries(readFileSync(work+'/status.private','utf8').split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1).trim().replace(/^"|"$/g,'')]}));
const db='supabase_db_crm-p2-isolated-lab';
assert.equal(execFileSync('docker',['ps','--filter','name=^/'+db+'$','--format','{{.Names}}'],{encoding:'utf8'}).trim(),db);
const sql=source=>execFileSync('docker',['exec','-i',db,'psql','-X','-A','-t','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],{input:source,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();
sql(readFileSync(process.env.GITHUB_WORKSPACE+'/supabase/candidates/crm_p3_receipt_transaction_LAB_ONLY.sql','utf8'));
sql("NOTIFY pgrst, 'reload schema';");await new Promise(r=>setTimeout(r,3000));
const secret=randomBytes(32).toString('hex'),conf={enabled:true,labOnly:true};
const ports=createLabPorts({labOnly:true,api:env.API_URL,anon:env.ANON_KEY,service:env.SERVICE_ROLE_KEY,fixtureSecret:secret});
async function identity(){
 const email='crm-p3-'+randomUUID()+'@example.test',password=randomBytes(24).toString('hex');
 const call=async(path,body,token)=>{const res=await fetch(env.API_URL+path,{method:'POST',redirect:'error',headers:{apikey:token,authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});assert.ok(res.ok,'local auth');return res.json()};
 const user=await call('/auth/v1/admin/users',{email,password,email_confirm:true},env.SERVICE_ROLE_KEY);
 const auth=await call('/auth/v1/token?grant_type=password',{email,password},env.ANON_KEY);
 return {id:user.id,token:auth.access_token};
}
const a=await identity(),b=await identity(),contact=randomUUID(),other=randomUUID(),conv=randomUUID();
sql("INSERT INTO public.contacts VALUES ('"+contact+"'),('"+other+"'); INSERT INTO public.service_conversations VALUES ('"+conv+"','"+contact+"');");
for(const [u,c] of [[a,contact],[b,other]])sql("INSERT INTO public.app_users VALUES ('"+randomUUID()+"','"+u.id+"',true,'Administrador'); INSERT INTO public.app_user_module_grants VALUES ('"+u.id+"','crm'); INSERT INTO crm_p2_private.access_grants VALUES ('"+u.id+"','"+c+"','read',now()+interval '1 hour',NULL);");
const doc=new TextEncoder().encode('Cidade: Itapema\nProduto: Trufas');
async function fixture(bytes=doc,mime='text/plain'){
 const e={receiptId:randomUUID(),provider:'meta',direction:'inbound',sender:'customer',instance:'fixture',externalMessageId:randomUUID(),mediaId:randomUUID(),messageId:randomUUID(),conversationId:conv,contactId:contact,mime};
 sql("INSERT INTO public.service_messages VALUES ('"+e.messageId+"','"+conv+"','customer');");
 const raw=JSON.stringify(e),sig='sha256='+createHmac('sha256',secret).update(raw).digest('hex');
 assert.equal(await ports.acceptSignedFixture(raw,'sha256='+'0'.repeat(64),bytes),false);
 assert.equal(await ports.acceptSignedFixture(raw,sig,bytes),true);
 assert.equal(await ports.acceptSignedFixture(raw,sig,bytes),false);
 return e;
}
const e=await fixture();
const outcomes=await Promise.all([privateInbound(e.receiptId,conf,ports),privateInbound(e.receiptId,conf,ports)]);
assert.equal(outcomes.filter(x=>x.state==='ready').length,1);
assert.ok(outcomes.some(x=>['existing','pending'].includes(x.state)));
assert.equal((await privateInbound(e.receiptId,conf,ports)).state,'existing');
const asset=sql("SELECT asset_id FROM crm_p2_private.reservations WHERE receipt_id='"+e.receiptId+"' AND state='ready';");
assert.ok(asset);assert.equal(sql("SELECT count(*) FROM crm_p2_private.assets WHERE message_id='"+e.messageId+"';"),'1');
const read=(u,purpose='read',signal)=>privateRead(new Request('http://127.0.0.1/lab',{method:'POST',headers:{authorization:'Bearer '+u.token},body:JSON.stringify({asset_id:asset,purpose}),signal}),conf,ports);
const allowed=await read(a);assert.equal(allowed.status,200);assert.deepEqual(new Uint8Array(await allowed.arrayBuffer()),doc);assert.equal((await read(b)).status,404);assert.equal((await read(a,'ocr')).status,404);
sql("INSERT INTO crm_p2_private.access_grants VALUES ('"+a.id+"','"+contact+"','ocr',now()+interval '1 hour',NULL);");
assert.equal((await read(a,'ocr')).status,200);
const revoked={...ports,storageDownload:async(...args)=>{const res=await ports.storageDownload(...args);sql("UPDATE crm_p2_private.access_grants SET revoked_at=now() WHERE auth_user_id='"+a.id+"' AND purpose='read';");return res}};
const req=new Request('http://127.0.0.1/lab',{method:'POST',headers:{authorization:'Bearer '+a.token},body:JSON.stringify({asset_id:asset,purpose:'read'})});
assert.equal((await privateRead(req,conf,revoked)).status,404);
const bad=await fixture(new Uint8Array([0,1,2]));assert.equal((await privateInbound(bad.receiptId,conf,ports)).state,'pending_reconciliation');
assert.equal(sql("SELECT state FROM crm_p2_private.reservations WHERE receipt_id='"+bad.receiptId+"';"),'reconcile');
const uncertain=await fixture();const failed={...ports,finish:async()=>{throw Error('synthetic transport failure')}};
assert.equal((await privateInbound(uncertain.receiptId,conf,failed)).state,'pending_reconciliation');
assert.equal(sql("SELECT state FROM crm_p2_private.reservations WHERE receipt_id='"+uncertain.receiptId+"';"),'reconcile');
assert.equal(sql("SELECT count(*) FROM crm_p2_private.assets WHERE message_id='"+uncertain.messageId+"';"),'0');
assert.equal(sql("SELECT count(*) FROM public.service_messages WHERE id='"+uncertain.messageId+"';"),'1');
const c=new AbortController();c.abort();assert.equal((await read(a,'read',c.signal)).status,404);
console.log('CRM_P3_CONNECTED_LOCAL_AUTH_STORAGE_CONCURRENCY_PASS');

if(process.env.CRM_PRE_P4_SESSION_LAB_ONLY==='YES'){
 const {privateReviewCandidate}=await import('../candidates/crm_pre_p4_review_gateway_LAB_ONLY.mjs');
 sql(readFileSync(process.env.GITHUB_WORKSPACE+'/supabase/candidates/crm_pre_p4_restricted_session_LAB_ONLY.sql','utf8'));
 sql("NOTIFY pgrst, 'reload schema';");await new Promise(r=>setTimeout(r,3000));
 assert.equal(sql("SELECT has_table_privilege('service_role','auth.sessions','SELECT') OR has_any_column_privilege('service_role','auth.sessions','SELECT');"),'f');
 assert.equal(sql("SELECT rolcanlogin OR rolsuper OR rolbypassrls FROM pg_roles WHERE rolname='crm_lab_session_reader';"),'f');
 assert.equal(sql("SELECT has_function_privilege('authenticated','crm_p2_private.session_is_live(uuid,uuid)','EXECUTE') OR has_function_privilege('anon','crm_p2_private.session_is_live(uuid,uuid)','EXECUTE');"),'f');
 sql("UPDATE crm_p2_private.access_grants SET revoked_at=NULL WHERE auth_user_id='"+a.id+"' AND purpose='read';");
 // Minimal valid PDF with one empty page; gateway bytes proof only, no repeat OCR.
 let pdf='%PDF-1.4\n';const offsets=[0];
 for(const [i,body] of ['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>'].entries()){offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+body+'\nendobj\n'}
 const xref=pdf.length;pdf+='xref\n0 4\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 const pdfBytes=new TextEncoder().encode(pdf),event=await fixture(pdfBytes,'application/pdf');
 assert.equal((await privateInbound(event.receiptId,conf,ports)).state,'ready');
 const id=sql("SELECT asset_id FROM crm_p2_private.reservations WHERE receipt_id='"+event.receiptId+"' AND state='ready';");
 const base={contact_id:contact,conversation_id:conv,message_id:event.messageId,purpose:'ocr'};
 const call=(u,action,extra={},config=conf,overrides=ports)=>privateReviewCandidate(new Request('http://127.0.0.1/lab',{method:'POST',headers:{authorization:'Bearer '+u.token},body:JSON.stringify({...base,action,...(action==='resolve'?{}:{asset_id:id}),...extra})}),config,overrides);
 assert.equal((await call(a,'resolve',{},{})).status,404);
 const resolved=await call(a,'resolve');assert.equal(resolved.status,200);assert.deepEqual(await resolved.json(),{asset_id:id});
 assert.equal((await call(a,'authorize')).status,204);
 assert.equal((await call(b,'resolve')).status,404);
 assert.equal((await call(a,'resolve',{contact_id:other})).status,404);
 assert.equal((await call(a,'resolve',{message_id:e.messageId})).status,404);
 assert.equal((await call(a,'read',{asset_id:asset})).status,404);
 assert.equal((await call(a,'read',{actor_id:a.id})).status,404);
 const readOk=await call(a,'read');assert.equal(readOk.status,200);assert.deepEqual(new Uint8Array(await readOk.arrayBuffer()),pdfBytes);
 const claims=JSON.parse(Buffer.from(a.token.split('.')[1],'base64url').toString('utf8'));const sid=claims.session_id;
 assert.equal(await ports.rpc('crm_pre_p4_lab_resolve_scope',{p_actor:b.id,p_session:sid,p_contact:contact,p_conversation:conv,p_message:event.messageId,p_asset:id}),null);
 sql("UPDATE auth.sessions SET not_after=clock_timestamp()-interval '1 second' WHERE id='"+sid+"';");
 assert.equal((await call(a,'read')).status,404);
 sql("UPDATE auth.sessions SET not_after=NULL WHERE id='"+sid+"';");
 assert.equal((await call(a,'authorize')).status,204);
 const revokeDuring={...ports,storageDownload:async(...args)=>{const response=await ports.storageDownload(...args);sql("DELETE FROM auth.sessions WHERE id='"+sid+"';");return response}};
 assert.equal((await call(a,'read',{},conf,revokeDuring)).status,404);
 assert.equal((await call(a,'resolve')).status,404);
 assert.equal(sql("SELECT count(*) FROM auth.sessions WHERE id='"+sid+"';"),'0');
 console.log('CRM_PRE_P4_RESTRICTED_SESSION_GATEWAY_PASS');
}
