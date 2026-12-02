import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync,spawn} from 'node:child_process';
import {createLabPorts} from './crm_p3_connected_ports_LAB_ONLY.mjs';
import {receiveProtectedAttachment} from '../candidates/crm_pre_p4_inbound_gateway_LAB_ONLY.mjs';
const work=process.env.CRM_P2_WORKSPACE;assert.ok(work?.startsWith('/tmp/crm-p2-disposable-'));assert.equal(process.env.CRM_PRE_P4_INBOUND_LAB_ONLY,'YES');
const env=Object.fromEntries(readFileSync(work+'/status.private','utf8').split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1).trim().replace(/^"|"$/g,'')]}));
const db='supabase_db_crm-p2-isolated-lab';
assert.equal(execFileSync('docker',['ps','--filter','name=^/'+db+'$','--format','{{.Names}}'],{encoding:'utf8'}).trim(),db);
const sql=source=>execFileSync('docker',['exec','-i',db,'psql','-X','-A','-t','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],{input:source,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();
const q=s=>"'"+String(s).replaceAll("'","''")+"'";
sql(readFileSync(process.env.GITHUB_WORKSPACE+'/supabase/candidates/crm_pre_p4_inbound_binding_LAB_ONLY.sql','utf8'));
sql("NOTIFY pgrst, 'reload schema';");await new Promise(r=>setTimeout(r,3000));
const ports=createLabPorts({labOnly:true,api:env.API_URL,anon:env.ANON_KEY,service:env.SERVICE_ROLE_KEY,fixtureSecret:randomBytes(32).toString('hex')});
const conf={labOnly:true,enabled:true},instance='fixture-inbound',contact=randomUUID(),other=randomUUID(),conv=randomUUID();
sql("INSERT INTO public.contacts VALUES ("+q(contact)+"),("+q(other)+"); INSERT INTO public.service_conversations VALUES ("+q(conv)+","+q(contact)+"); INSERT INTO crm_p2_private.inbound_enabled VALUES ("+q(instance)+");");
const baseline=()=>sql("SELECT md5(coalesce(string_agg(to_jsonb(o)::text,',' ORDER BY id),'')) FROM storage.objects o WHERE bucket_id='media';");
const before=baseline(),doc=new TextEncoder().encode('Cidade: Itapema\nProduto: Trufas');
let downloads=0;
const current=(id,signal)=>ports.rpc('crm_pre_p4_lab_inbound_current',{p_receipt:id},signal);
function fixture(persist=true){
 const ctx={receiptId:randomUUID(),providerReceiptId:randomUUID(),messageId:randomUUID(),conversationId:conv,contactId:contact},external=randomUUID(),mediaId=randomUUID();
 const e={accepted:true,providerName:'meta_cloud_api',providerInstanceRef:instance,eventType:'message',direction:'inbound',source:'provider',messageType:'document',externalMessageId:external,mediaId,mediaMimeType:'text/plain',deduplicationKey:'meta_cloud_api:'+instance+':message:'+external};
 sql("INSERT INTO public.integration_webhook_receipts VALUES ("+[ctx.providerReceiptId,e.providerName,instance,'message',e.deduplicationKey,'processing'].map(q).join(',')+");");
 if(persist)sql("INSERT INTO public.service_messages(id,conversation_id,sender,provider_name,provider_instance_ref,external_message_id,direction,media_mime_type) VALUES ("+[ctx.messageId,conv,'customer',e.providerName,instance,external,'inbound',e.mediaMimeType].map(q).join(',')+");");
 return {ctx,e};
}
function bound(f,bytes=doc){
 return {...ports,
  bindVerifiedInbound:(e,c,s)=>ports.rpc('crm_pre_p4_lab_bind_inbound',{p_receipt:c.receiptId,p_provider_receipt:c.providerReceiptId,p_instance:e.providerInstanceRef,p_external:e.externalMessageId,p_media:e.mediaId,p_message:c.messageId,p_conversation:c.conversationId,p_contact:c.contactId,p_mime:e.mediaMimeType},s),
  verifiedReceipt:async(id,s)=>await current(id,s)?ports.verifiedReceipt(id,s):null,
  reserve:async(e,s)=>await current(e.receiptId,s)?ports.reserve(e,s):null,
  providerDownload:async(e,s)=>{assert.equal(e.mediaId,f.e.mediaId);assert.equal(e.receiptId,f.ctx.receiptId);assert.equal(await current(e.receiptId,s),true);downloads++;return new Response(bytes.slice(),{headers:{'Content-Type':e.mime}})},
  finish:(e,r,m,s)=>ports.rpc('crm_pre_p4_lab_finish_inbound',{p_receipt:e.receiptId,p_asset:r.assetId,p_key:r.objectKey,p_sha:m.sha256,p_bytes:m.bytes,p_mime:m.mime},s)
 };
}
const invoke=(f,p=bound(f),config=conf)=>receiveProtectedAttachment(f.e,f.ctx,config,p);
const missing=fixture(false);assert.equal((await invoke(missing)).state,'pending_reconciliation');assert.equal(downloads,0);
const f=fixture();assert.equal((await invoke(f,bound(f),{})).state,'disabled');assert.equal(downloads,0);
assert.equal((await receiveProtectedAttachment({...f.e,direction:'outbound'},f.ctx,conf,bound(f))).state,'ignored');
assert.equal((await receiveProtectedAttachment({...f.e,deduplicationKey:'wrong'},f.ctx,conf,bound(f))).state,'ignored');
assert.equal((await receiveProtectedAttachment(f.e,{...f.ctx,providerReceiptId:randomUUID()},conf,bound(f))).state,'pending_reconciliation');
sql("DELETE FROM crm_p2_private.inbound_enabled WHERE instance="+q(instance));assert.equal((await invoke(f)).state,'pending_reconciliation');assert.equal(downloads,0);
sql("INSERT INTO crm_p2_private.inbound_enabled VALUES ("+q(instance)+");");
assert.equal((await invoke(f)).state,'ready');assert.equal(downloads,1);
assert.equal((await invoke(f)).state,'existing');assert.equal(downloads,1);
assert.equal((await receiveProtectedAttachment({...f.e,mediaId:randomUUID()},f.ctx,conf,bound(f))).state,'pending_reconciliation');assert.equal(downloads,1);
assert.equal(sql("SELECT count(*) FROM crm_p2_private.assets WHERE message_id="+q(f.ctx.messageId)),'1');
const bad=fixture();assert.equal((await invoke(bad,bound(bad,new Uint8Array([0,1,2])))).state,'pending_reconciliation');
assert.equal(sql("SELECT state FROM crm_p2_private.reservations WHERE receipt_id="+q(bad.ctx.receiptId)),'reconcile');
const changed=fixture(),bp=bound(changed);const mutating={...bp,privateUpload:async(...args)=>{await bp.privateUpload(...args);sql("UPDATE public.service_messages SET external_message_id="+q(randomUUID())+" WHERE id="+q(changed.ctx.messageId));}};
assert.equal((await invoke(changed,mutating)).state,'pending_reconciliation');
assert.equal(sql("SELECT state FROM crm_p2_private.reservations WHERE receipt_id="+q(changed.ctx.receiptId)),'reconcile');
assert.equal(sql("SELECT count(*) FROM crm_p2_private.assets WHERE message_id IN ("+[bad.ctx.messageId,changed.ctx.messageId].map(q).join(',')+")"),'0');
for(const x of [f,bad,changed])assert.equal(sql("SELECT count(*) FROM public.service_messages WHERE id="+q(x.ctx.messageId)+" AND media_url IS NULL"),'1');
assert.equal(baseline(),before);
assert.equal(sql("SELECT has_function_privilege('authenticated','public.crm_pre_p4_lab_bind_inbound(uuid,uuid,text,text,text,uuid,uuid,uuid,text)','EXECUTE') OR has_function_privilege('anon','public.crm_pre_p4_lab_bind_inbound(uuid,uuid,text,text,text,uuid,uuid,uuid,text)','EXECUTE')"),'f');
console.log('CRM_PRE_P4_PROTECTED_INBOUND_PASS');

if(process.env.CRM_PRE_P4_UPLOAD_RECOVERY_LAB_ONLY==='YES'){
 const {withDurableUpload,reconcilePrivateUpload}=await import('../candidates/crm_pre_p4_upload_recovery_LAB_ONLY.mjs');
 sql(readFileSync(process.env.GITHUB_WORKSPACE+'/supabase/candidates/crm_pre_p4_upload_recovery_LAB_ONLY.sql','utf8'));
 sql("NOTIFY pgrst, 'reload schema';");await new Promise(r=>setTimeout(r,3000));
 const extend=p=>({...p,
  recordIntent:(id,r,sha,n,mime,s)=>ports.rpc('crm_pre_p4_lab_record_upload_intent',{p_receipt:id,p_asset:r.assetId,p_key:r.objectKey,p_sha:sha,p_bytes:n,p_mime:mime},s),
  recoveryIntent:(id,s)=>ports.rpc('crm_pre_p4_lab_recovery_intent',{p_receipt:id},s),
  commitIntent:(id,r,sha,n,mime,recover,s)=>ports.rpc('crm_pre_p4_lab_commit_upload',{p_receipt:id,p_asset:r.assetId,p_key:r.objectKey,p_sha:sha,p_bytes:n,p_mime:mime,p_recovery:recover},s)
 });
 const durable=(f,p=extend(bound(f)))=>withDurableUpload(p,f.ctx.receiptId);
 const good=fixture(),countBefore=downloads;
 const concurrent=await Promise.all([invoke(good,durable(good)),invoke(good,durable(good))]);
 assert.equal(concurrent.filter(x=>x.state==='ready').length,1);
 assert.ok(concurrent.some(x=>['existing','pending'].includes(x.state)));
 assert.equal(downloads,countBefore+1);
 assert.equal(sql("SELECT count(*) FROM crm_p2_private.upload_intent WHERE receipt_id="+q(good.ctx.receiptId)),'1');
 assert.equal(sql("SELECT count(*) FROM crm_p2_private.assets WHERE message_id="+q(good.ctx.messageId)),'1');
 const lost=fixture(),lp=extend(bound(lost));
 const uncertain={...lp,commitIntent:async()=>{throw Error('synthetic lost response before finalize')}};
 assert.equal((await invoke(lost,durable(lost,uncertain))).state,'pending_reconciliation');
 assert.equal(sql("SELECT state FROM crm_p2_private.reservations WHERE receipt_id="+q(lost.ctx.receiptId)),'reconcile');
 assert.equal(sql("SELECT count(*) FROM crm_p2_private.upload_intent WHERE receipt_id="+q(lost.ctx.receiptId)),'1');
 assert.equal(sql("SELECT count(*) FROM crm_p2_private.assets WHERE message_id="+q(lost.ctx.messageId)),'0');
 const corrupt={...lp,storageDownload:async()=>new Response(new Uint8Array(doc.length).fill(65),{headers:{'Content-Type':'text/plain'}})};
 assert.equal((await reconcilePrivateUpload(lost.ctx.receiptId,conf,corrupt)).state,'pending_reconciliation');
 const beforeRecovery=downloads;
 const recovered=await Promise.all([reconcilePrivateUpload(lost.ctx.receiptId,conf,lp),reconcilePrivateUpload(lost.ctx.receiptId,conf,lp)]);
 assert.ok(recovered.some(x=>x.state==='ready'));
 assert.equal(downloads,beforeRecovery);
 assert.equal(sql("SELECT state FROM crm_p2_private.reservations WHERE receipt_id="+q(lost.ctx.receiptId)),'ready');
 assert.equal(sql("SELECT count(*) FROM crm_p2_private.assets WHERE message_id="+q(lost.ctx.messageId)),'1');
 assert.equal((await reconcilePrivateUpload(lost.ctx.receiptId,conf,lp)).state,'not_recoverable');
 const absent=fixture(),ap=extend(bound(absent));
 assert.equal((await invoke(absent,durable(absent,{...ap,privateUpload:async()=>{throw Error('upload interrupted before storage')}}))).state,'pending_reconciliation');
 assert.equal((await reconcilePrivateUpload(absent.ctx.receiptId,conf,ap)).state,'pending_reconciliation');
 assert.equal(sql("SELECT state FROM crm_p2_private.reservations WHERE receipt_id="+q(absent.ctx.receiptId)),'reconcile');
 assert.equal(sql("SELECT count(*) FROM crm_p2_private.assets WHERE message_id="+q(absent.ctx.messageId)),'0');
 const done=fixture(),dp=extend(bound(done));
 assert.equal((await invoke(done,durable(done,{...dp,commitIntent:async(...args)=>{assert.equal(await dp.commitIntent(...args),'ready');throw Error('response lost after commit')}}))).state,'pending_reconciliation');
 assert.equal((await invoke(done,durable(done))).state,'existing');
 assert.equal(sql("SELECT count(*) FROM crm_p2_private.assets WHERE message_id="+q(done.ctx.messageId)),'1');
 assert.equal(baseline(),before);
 assert.equal(sql("SELECT has_function_privilege('authenticated','public.crm_pre_p4_lab_commit_upload(uuid,uuid,uuid,text,integer,text,boolean)','EXECUTE') OR has_function_privilege('anon','public.crm_pre_p4_lab_commit_upload(uuid,uuid,uuid,text,integer,text,boolean)','EXECUTE')"),'f');
 console.log('CRM_PRE_P4_DURABLE_UPLOAD_RECOVERY_PASS');
}

if(process.env.CRM_PRE_P4_OFFICIAL_WIRING_LAB_ONLY==='YES'){
 const {createPrivateDocumentPorts}=await import('../functions/_shared/crm/private-documents/server-ports.mjs');
 const {receiveProtectedAttachment}=await import('../functions/_shared/crm/private-documents/inbound-gateway.mjs');
 const {privateReviewCandidate}=await import('../functions/_shared/crm/private-documents/review-gateway.mjs');
 const {withDurableUpload,reconcilePrivateUpload}=await import('../functions/_shared/crm/private-documents/upload-recovery.mjs');
 const {digest}=await import('../functions/_shared/crm/private-documents/meta-download.mjs');
 const {CRM_PRIVATE_DOCUMENTS_SERVER_ENABLED,CRM_PRIVATE_DOCUMENTS_PILOT_INSTANCE,isPrivateInboundCandidate,isPrivateInboundProtectedScope,resolvePrivateInboundProtectedScope,receiveOfficialPrivateDocument,serveOfficialPrivateReview}=await import('../functions/_shared/crm/private-documents/official.mjs');
 const never=()=>{throw Error('unselected scope must not read environment')};
 assert.equal(CRM_PRIVATE_DOCUMENTS_SERVER_ENABLED,true);
 assert.equal(CRM_PRIVATE_DOCUMENTS_PILOT_INSTANCE,'150996208104539');
 assert.equal(isPrivateInboundCandidate({...f.e,providerInstanceRef:CRM_PRIVATE_DOCUMENTS_PILOT_INSTANCE}),true);
 assert.equal(isPrivateInboundCandidate({...f.e,providerInstanceRef:CRM_PRIVATE_DOCUMENTS_PILOT_INSTANCE},false),false);
 assert.equal(isPrivateInboundCandidate(f.e),false);
 assert.equal((await receiveOfficialPrivateDocument(f.e,f.ctx,never)).state,'ignored');
 const originOnly=name=>{if(name==='CRM_PRIVATE_DOCUMENTS_APP_ORIGIN')return undefined;throw Error('untrusted origin must not read backend credentials')};
 assert.equal((await serveOfficialPrivateReview(new Request('http://127.0.0.1/review',{method:'POST',headers:{origin:'https://foreign.example.test'}}),originOnly)).status,404);
 const missingConfig=()=>undefined;
 assert.equal((await serveOfficialPrivateReview(new Request('http://127.0.0.1/review',{method:'POST'}),missingConfig)).status,404);
 // Reproduce the real fields and absence of direct session grants, exclusively in fixture.
 sql("ALTER TABLE public.service_messages ADD COLUMN source text; ALTER TABLE public.service_conversations ADD COLUMN channel text NOT NULL DEFAULT 'whatsapp'; ALTER TABLE public.app_users ADD COLUMN access_model text NOT NULL DEFAULT 'legacy'; REVOKE SELECT ON auth.sessions FROM service_role;");
 sql(readFileSync(process.env.GITHUB_WORKSPACE+'/supabase/candidates/crm_private_documents_official_contract_PRE_P4.sql','utf8'));
 sql(readFileSync(process.env.GITHUB_WORKSPACE+'/supabase/candidates/crm_private_documents_legacy_admin_compatibility.sql','utf8'));
 sql(readFileSync(process.env.GITHUB_WORKSPACE+'/supabase/candidates/crm_private_documents_protected_sender_scope.sql','utf8'));
 sql("NOTIFY pgrst, 'reload schema';");await new Promise(r=>setTimeout(r,3000));
 assert.equal(sql("SELECT count(*) FROM crm_private_documents.inbound_enabled"),'0');
 assert.equal(sql("SELECT count(*) FROM crm_private_documents.access_grants"),'0');
 assert.equal(sql("SELECT has_any_column_privilege('service_role','auth.sessions','SELECT')"),'f');
 const instance2='12345',senderId='550000000001';
 sql("INSERT INTO crm_private_documents.inbound_enabled VALUES ("+q(instance2)+");");
 sql("INSERT INTO crm_private_documents.provider_contact_authority(instance,sender_id,conversation_id,contact_id) VALUES ("+[instance2,senderId,conv,contact].map(q).join(',')+");");
 const pdfBytes=new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
 const sha=await digest(pdfBytes);
 const metaFetch=async(url,opts)=>{
  assert.equal(opts.redirect,'error');assert.equal(opts.headers.Authorization,'Bearer synthetic-only');
  if(url.hostname==='graph.facebook.com'){
   assert.equal(url.searchParams.get('phone_number_id'),instance2);
   const id=url.pathname.split('/').at(-1);
   return Response.json({id,messaging_product:'whatsapp',mime_type:'application/pdf',file_size:pdfBytes.length,sha256:sha,url:'https://lookaside.fbsbx.com/whatsapp_business/attachments/?synthetic=1'});
  }
  assert.equal(url.hostname,'lookaside.fbsbx.com');return new Response(pdfBytes,{headers:{'Content-Type':'application/pdf'}});
 };
 const op=createPrivateDocumentPorts({...conf,allowImages:true,projectUrl:env.API_URL,serviceKey:env.SERVICE_ROLE_KEY,publicKey:env.ANON_KEY,meta:{phoneNumberId:instance2,graphVersion:'v27.0',accessToken:'synthetic-only'},providerFetch:metaFetch});
 const context=async()=>{
  const messageId=randomUUID(),receiptId=randomUUID(),external=randomUUID(),mediaId='67890',dedup='meta_cloud_api:'+instance2+':message:'+external;
  sql("INSERT INTO public.integration_webhook_receipts VALUES ("+[receiptId,'meta_cloud_api',instance2,'message',dedup,'processing'].map(q).join(',')+");");
  sql("INSERT INTO public.service_messages(id,conversation_id,sender,provider_name,provider_instance_ref,external_message_id,direction,media_mime_type,source) VALUES ("+[messageId,conv,'customer','meta_cloud_api',instance2,external,'inbound','application/pdf','provider'].map(q).join(',')+");");
  const entry={ctx:{receiptId,providerReceiptId:receiptId,messageId,conversationId:conv,contactId:contact},e:{accepted:true,providerName:'meta_cloud_api',providerInstanceRef:instance2,providerInstanceObserved:true,contactPhoneRaw:senderId,eventType:'message',direction:'inbound',source:'provider',messageType:'document',externalMessageId:external,mediaId,mediaMimeType:'application/pdf',deduplicationKey:dedup}};
  assert.equal(await op.stagePrelink(entry.e,entry.ctx),true);return entry;
 };
 const a=await context(),p=withDurableUpload(op,a.ctx.receiptId);
 assert.equal((await receiveProtectedAttachment(a.e,a.ctx,conf,p)).state,'ready');
 sql("UPDATE public.integration_webhook_receipts SET processing_status='processed' WHERE id="+q(a.ctx.receiptId));
 const asset=sql("SELECT asset_id FROM crm_private_documents.reservations WHERE receipt_id="+q(a.ctx.receiptId));
 assert.ok(asset);
 async function identity(){
  const email='crm-official-'+randomUUID()+'@example.test',password=randomBytes(24).toString('hex');
  const call=async(path,body,key)=>{const res=await fetch(env.API_URL+path,{method:'POST',headers:{apikey:key,authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)});assert.ok(res.ok,'local synthetic auth');return res.json()};
  const user=await call('/auth/v1/admin/users',{email,password,email_confirm:true},env.SERVICE_ROLE_KEY);
  const auth=await call('/auth/v1/token?grant_type=password',{email,password},env.ANON_KEY);
  return {id:user.id,token:auth.access_token};
 }
 const operator=await identity(),outsider=await identity();
 for(const u of [operator,outsider])sql("INSERT INTO public.app_users(id,auth_user_id,is_active,role) VALUES ("+[randomUUID(),u.id].map(q).join(',')+",true,'Administrador'); INSERT INTO public.app_user_module_grants VALUES ("+[u.id,'crm'].map(q).join(',')+");");
 for(const purpose of ['read','ocr'])sql("INSERT INTO crm_private_documents.access_grants VALUES ("+[operator.id,contact,purpose].map(q).join(',')+",now()+interval '1 hour',NULL);");
 const scope={contact_id:contact,conversation_id:conv,message_id:a.ctx.messageId,purpose:'ocr'};
 const review=(u,action,extra={})=>privateReviewCandidate(new Request('http://127.0.0.1/review',{method:'POST',headers:{authorization:'Bearer '+u.token},body:JSON.stringify({...scope,action,...(action==='resolve'?{}:{asset_id:asset}),...extra})}),{...conf,allowImages:true},op);
 const resolved=await review(operator,'resolve');assert.equal(resolved.status,200);assert.deepEqual(await resolved.json(),{asset_id:asset});
 assert.equal((await review(outsider,'resolve')).status,404);
 assert.equal((await review(operator,'resolve',{contact_id:other})).status,404);
 // Existing administrator has no duplicate CRM module grant; individual document access still required.
 sql("DELETE FROM public.app_user_module_grants WHERE auth_user_id="+q(operator.id));
 assert.equal((await review(operator,'resolve')).status,200);
 sql("UPDATE public.app_users SET role='PRODUÇÃO' WHERE auth_user_id="+q(operator.id));
 assert.equal((await review(operator,'resolve')).status,404);
 sql("UPDATE public.app_users SET role='Administrador',access_model='scoped' WHERE auth_user_id="+q(operator.id));
 assert.equal((await review(operator,'resolve')).status,404);
 sql("UPDATE public.app_users SET access_model='legacy',is_active=false WHERE auth_user_id="+q(operator.id));
 assert.equal((await review(operator,'resolve')).status,404);
 sql("UPDATE public.app_users SET is_active=true WHERE auth_user_id="+q(operator.id));
 assert.equal((await review(outsider,'resolve')).status,404);
 console.log('CRM_LEGACY_ADMIN_COMPATIBILITY_PASS');
 // ID06A uses the same disposable database and verified Auth identities.
 sql("ALTER TABLE public.contacts ADD COLUMN phone_normalized text; ALTER TABLE public.contacts ADD COLUMN is_active boolean DEFAULT true; ALTER TABLE public.service_conversations ADD COLUMN contact_handle text;");
 sql(readFileSync(process.env.GITHUB_WORKSPACE+'/supabase/candidates/crm_id06_operational_activation.sql','utf8'));
 sql(readFileSync(process.env.GITHUB_WORKSPACE+'/supabase/candidates/crm_id06b_manage_contact_access.sql','utf8'));
 sql("NOTIFY pgrst, 'reload schema';");await new Promise(r=>setTimeout(r,3000));
 const newContact=randomUUID(),newConv=randomUUID(),newSender='5511999990000',newExternal=randomUUID(),newReceipt=randomUUID(),newMessage=randomUUID();
 sql("INSERT INTO public.contacts(id,phone_normalized,is_active) VALUES ("+[newContact,newSender].map(q).join(',')+",true); INSERT INTO public.service_conversations(id,contact_id,contact_handle,channel) VALUES ("+[newConv,newContact,newSender,'whatsapp'].map(q).join(',')+"); INSERT INTO public.integration_webhook_receipts VALUES ("+[newReceipt,'meta_cloud_api',instance2,'message','meta_cloud_api:'+instance2+':message:'+newExternal,'processed'].map(q).join(',')+"); INSERT INTO public.service_messages(id,conversation_id,sender,provider_name,provider_instance_ref,external_message_id,direction,media_mime_type,source) VALUES ("+[newMessage,newConv,'customer','meta_cloud_api',instance2,newExternal,'inbound','application/pdf','provider'].map(q).join(',')+");");
 const activationBody={action:'activate_contact',confirmed:true,contact_id:newContact,conversation_id:newConv,sender_id:newSender};
 const activate=(u,extra={})=>privateReviewCandidate(new Request('http://127.0.0.1/review',{method:'POST',headers:{authorization:'Bearer '+u.token},body:JSON.stringify({...activationBody,...extra})}),{...conf,serverCandidate:true,operationalInstance:instance2},op);
 assert.equal((await activate(outsider)).status,404);
 assert.equal((await activate(operator,{confirmed:false})).status,404);
 assert.equal((await activate(operator,{sender_id:'5511999990001'})).status,404);
 assert.equal((await activate(operator,{contact_id:other})).status,404);
 const manage=(u,action='contact_access_status',extra={})=>privateReviewCandidate(new Request('http://127.0.0.1/review',{method:'POST',headers:{authorization:'Bearer '+u.token},body:JSON.stringify({action,contact_id:newContact,conversation_id:newConv,...extra})}),{...conf,serverCandidate:true,operationalInstance:instance2},op);
 // An active administrator may inspect own status, even without a document grant.
 const outsiderStatus=await manage(outsider);assert.equal(outsiderStatus.status,200);assert.equal((await outsiderStatus.json()).access,'none');
 sql("UPDATE public.app_users SET role='PRODUÇÃO' WHERE auth_user_id="+q(outsider.id));
 assert.equal((await manage(outsider)).status,404);
 assert.equal((await activate(outsider)).status,404);
 sql("UPDATE public.app_users SET role='Administrador' WHERE auth_user_id="+q(outsider.id));
 assert.equal((await manage(operator,'contact_access_status',{contact_id:other})).status,404);
 const beforeAccess=await manage(operator);assert.equal(beforeAccess.status,200);
 const proposed=await beforeAccess.json();assert.equal(proposed.access,'none');assert.equal(proposed.binding,'not_linked');assert.equal(proposed.suggested_sender,newSender);
 assert.equal(sql("SELECT count(*) FROM crm_private_documents.access_grants WHERE contact_id="+q(newContact)),'0');
 assert.equal((await activate(operator)).status,204);
 const afterAccess=await manage(operator);assert.equal(afterAccess.status,200);assert.equal((await afterAccess.json()).access,'active');

 assert.equal(sql("SELECT count(*) FROM crm_private_documents.provider_contact_authority WHERE contact_id="+q(newContact)),'1');
 assert.equal(sql("SELECT count(*) FROM crm_private_documents.access_grants WHERE contact_id="+q(newContact)+" AND auth_user_id="+q(operator.id)),'2');
 assert.equal(sql("SELECT count(*) FROM crm_private_documents.access_grants WHERE contact_id="+q(newContact)+" AND auth_user_id="+q(outsider.id)),'0');
 assert.equal(sql("SELECT max(valid_until)=(SELECT min(valid_until) FROM crm_private_documents.access_grants WHERE contact_id="+q(contact)+" AND auth_user_id="+q(operator.id)+") FROM crm_private_documents.access_grants WHERE contact_id="+q(newContact)),'t');
 assert.equal(sql("SELECT count(*) FROM crm_private_documents.operational_approvals WHERE contact_id="+q(newContact)+" AND actor="+q(operator.id)),'1');
 assert.equal((await manage(operator,'revoke_contact_access',{confirmed:false})).status,404);
 // Self-revocation by another administrator cannot revoke the actual operator.
 const otherRev=await manage(outsider,'revoke_contact_access',{confirmed:true});assert.equal(otherRev.status,200);assert.equal((await otherRev.json()).access,'none');
 assert.equal((await (await manage(operator)).json()).access,'active');
 sql("UPDATE public.app_users SET role='PRODUÇÃO' WHERE auth_user_id="+q(outsider.id));
 assert.equal((await manage(outsider,'revoke_contact_access',{confirmed:true})).status,404);
 sql("UPDATE public.app_users SET role='Administrador' WHERE auth_user_id="+q(outsider.id));
 const rev=await manage(operator,'revoke_contact_access',{confirmed:true});assert.equal(rev.status,200);const revoked=await rev.json();assert.equal(revoked.access,'revoked');assert.equal(revoked.binding,'protected');assert.equal(revoked.can_revoke,false);
 assert.equal(sql("SELECT count(*) FROM crm_private_documents.access_grants WHERE contact_id="+q(newContact)+" AND revoked_at IS NOT NULL"),'2');
 assert.equal(sql("SELECT count(*) FROM crm_private_documents.provider_contact_authority WHERE contact_id="+q(newContact)+" AND revoked_at IS NULL"),'1');
 assert.equal(sql("SELECT has_function_privilege('authenticated','public.crm_private_document_manage_contact_access(uuid,uuid,text,uuid,uuid,text)','EXECUTE')"),'f');
 console.log('CRM_ID06B_STATUS_AND_REVOCATION_PASS');
 assert.equal((await activate(operator)).status,404);
 assert.equal(sql("SELECT has_function_privilege('authenticated','public.crm_private_document_activate_contact(uuid,uuid,text,text,uuid,uuid)','EXECUTE') OR has_function_privilege('anon','crm_private_documents.activate_contact(uuid,uuid,text,text,uuid,uuid)','EXECUTE')"),'f');
 console.log('CRM_ID06_ADMIN_ACTIVATION_PASS');

 const got=await review(operator,'read');assert.equal(got.status,200);assert.deepEqual(new Uint8Array(await got.arrayBuffer()),pdfBytes);
 sql("UPDATE crm_private_documents.access_grants SET revoked_at=now() WHERE auth_user_id="+q(operator.id)+" AND purpose='ocr';");
 assert.equal((await review(operator,'authorize')).status,404);
 const interrupted=await context(),broken={...op,commitIntent:async()=>{throw Error('synthetic response loss')}};
 assert.equal((await receiveProtectedAttachment(interrupted.e,interrupted.ctx,conf,withDurableUpload(broken,interrupted.ctx.receiptId))).state,'pending_reconciliation');
 sql("UPDATE public.integration_webhook_receipts SET processing_status='processed' WHERE id="+q(interrupted.ctx.receiptId));
 assert.equal((await reconcilePrivateUpload(interrupted.ctx.receiptId,conf,op)).state,'ready');
 assert.equal(sql("SELECT count(*) FROM crm_private_documents.assets WHERE message_id="+q(interrupted.ctx.messageId)),'1');
 assert.equal(baseline(),before);
 assert.equal(sql("SELECT has_function_privilege('authenticated','public.crm_private_document_resolve_scope(uuid,uuid,uuid,uuid,uuid,uuid)','EXECUTE') OR has_function_privilege('anon','public.crm_private_document_bind_inbound(uuid,uuid,text,text,text,uuid,uuid,uuid,text)','EXECUTE')"),'f');
 console.log('CRM_PRE_P4_OFFICIAL_WIRING_LOCAL_PASS');

 const {stagePrivatePrelink,recoverSignedPrivateReplay}=await import('../functions/_shared/crm/private-documents/prelink-recovery.mjs');
 const {stageOfficialPrivatePrelink,recoverOfficialPrivateReplay}=await import('../functions/_shared/crm/private-documents/official.mjs');
 assert.equal(await stageOfficialPrivatePrelink(a.e,a.ctx,never),false);
 assert.equal((await recoverOfficialPrivateReplay(a.e,never)).state,'ignored');
 function prelinkFixture(){
  const messageId=randomUUID(),receiptId=randomUUID(),external=randomUUID(),mediaId='67890',dedup='meta_cloud_api:'+instance2+':message:'+external;
  sql("INSERT INTO public.integration_webhook_receipts VALUES ("+[receiptId,'meta_cloud_api',instance2,'message',dedup,'processing'].map(q).join(',')+");");
  const ctx={receiptId,providerReceiptId:receiptId,messageId,conversationId:conv,contactId:contact};
  const e={accepted:true,providerName:'meta_cloud_api',providerInstanceRef:instance2,providerInstanceObserved:true,contactPhoneRaw:senderId,eventType:'message',direction:'inbound',source:'provider',messageType:'document',externalMessageId:external,mediaId,mediaMimeType:'application/pdf',deduplicationKey:dedup};
  const persist=()=>sql("INSERT INTO public.service_messages(id,conversation_id,sender,provider_name,provider_instance_ref,external_message_id,direction,media_mime_type,source) VALUES ("+[messageId,conv,'customer','meta_cloud_api',instance2,external,'inbound','application/pdf','provider'].map(q).join(',')+");");
  return {ctx,e,persist};
 }
 const pending=prelinkFixture();
 assert.equal(await stagePrivatePrelink(pending.e,pending.ctx,conf,op),true);
 assert.equal(await stagePrivatePrelink(pending.e,pending.ctx,conf,op),true);
 assert.equal(await stagePrivatePrelink({...pending.e,mediaId:'99999'},pending.ctx,conf,op),false);
 assert.equal((await recoverSignedPrivateReplay(pending.e,conf,op)).state,'pending_reconciliation');
 assert.equal(sql("SELECT count(*) FROM public.service_messages WHERE id="+q(pending.ctx.messageId)),'0');
 pending.persist();
 sql("UPDATE public.integration_webhook_receipts SET processing_status='processed' WHERE id="+q(pending.ctx.receiptId));
 assert.equal((await recoverSignedPrivateReplay({...pending.e,mediaId:'99999'},conf,op)).state,'pending_reconciliation');
 assert.equal((await recoverSignedPrivateReplay(pending.e,conf,op)).state,'ready');
 assert.equal((await recoverSignedPrivateReplay(pending.e,conf,op)).state,'existing');
 assert.equal(sql("SELECT count(*) FROM crm_private_documents.assets WHERE message_id="+q(pending.ctx.messageId)),'1');
 assert.equal(sql("SELECT count(*) FROM public.service_messages WHERE id="+q(pending.ctx.messageId)+" AND media_url IS NULL"),'1');
 const unstaged=prelinkFixture();unstaged.persist();
 assert.equal((await recoverSignedPrivateReplay(unstaged.e,conf,op)).state,'pending_reconciliation');
 const changedContext=prelinkFixture();assert.equal(await stagePrivatePrelink(changedContext.e,changedContext.ctx,conf,op),true);changedContext.persist();
 sql("UPDATE public.service_conversations SET contact_id="+q(other)+" WHERE id="+q(conv));
 assert.equal((await recoverSignedPrivateReplay(changedContext.e,conf,op)).state,'pending_reconciliation');
 sql("UPDATE public.service_conversations SET contact_id="+q(contact)+" WHERE id="+q(conv));
 const crashed=prelinkFixture();assert.equal(await stagePrivatePrelink(crashed.e,crashed.ctx,conf,op),true);crashed.persist();
 // Simulate abrupt process death: reserve + durable intent + upload; no catch/mark.
 const rid=await op.recoverPrelink(crashed.e);assert.equal(rid,crashed.ctx.receiptId);
 const event=await op.verifiedReceipt(rid);const reservation=await op.reserve(event);
 assert.equal(reservation.state,'reserved');
 assert.equal(await op.recordIntent(rid,reservation,sha,pdfBytes.length,'application/pdf'),true);
 await op.privateUpload(reservation.objectKey,pdfBytes,'application/pdf');
 assert.equal(sql("SELECT state FROM crm_private_documents.reservations WHERE receipt_id="+q(rid)),'reserved');
 const results=await Promise.all([recoverSignedPrivateReplay(crashed.e,conf,op),recoverSignedPrivateReplay(crashed.e,conf,op)]);
 assert.ok(results.some(x=>x.state==='ready'||x.state==='existing'));
 assert.equal(sql("SELECT count(*) FROM crm_private_documents.assets WHERE message_id="+q(crashed.ctx.messageId)),'1');
 const empty=prelinkFixture();assert.equal(await stagePrivatePrelink(empty.e,empty.ctx,conf,op),true);empty.persist();
 const emptyId=await op.recoverPrelink(empty.e),emptyEvent=await op.verifiedReceipt(emptyId);await op.reserve(emptyEvent);
 assert.equal((await recoverSignedPrivateReplay(empty.e,conf,op)).state,'pending_reconciliation');
 assert.equal(sql("SELECT state FROM crm_private_documents.reservations WHERE receipt_id="+q(emptyId)),'reserved');
 assert.equal(baseline(),before);
 assert.equal(sql("SELECT has_function_privilege('authenticated','public.crm_private_document_recover_prelink(text,text,text,text,text)','EXECUTE') OR has_function_privilege('anon','public.crm_private_document_stage_prelink(uuid,text,text,text,text,uuid,uuid,uuid,text)','EXECUTE')"),'f');
 console.log('CRM_PRE_P4_PRELINK_EXACT_RECOVERY_PASS');

 // Independent authority is provisioned only by the lab administrator.
 assert.equal(isPrivateInboundCandidate(pending.e,true,instance2),true);
 assert.equal(isPrivateInboundCandidate({...pending.e,providerInstanceRef:'99999'},true,instance2),false);
 assert.equal(isPrivateInboundCandidate(pending.e,true,null),false);
 assert.equal(isPrivateInboundCandidate(pending.e,false,instance2),false);
 assert.equal(isPrivateInboundProtectedScope(pending.e),false);
 assert.equal(isPrivateInboundProtectedScope(pending.e,instance2),true);
 assert.equal(isPrivateInboundProtectedScope({...pending.e,providerInstanceRef:'99999'},instance2),false);
 assert.equal(isPrivateInboundProtectedScope({...pending.e,messageType:'text'},instance2),false);
 assert.equal(isPrivateInboundProtectedScope({...pending.e,direction:'outbound'},instance2),false);
 assert.equal((await receiveOfficialPrivateDocument(pending.e,pending.ctx,never)).state,'ignored');
 console.log('CRM_G2_SUSPENSION_RETAINS_PRIVATE_SCOPE_PASS');
 const scopeLookup=async (instance,sender)=>sql("BEGIN; SET LOCAL ROLE service_role; SELECT public.crm_private_document_protected_sender("+q(instance)+","+q(sender)+"); COMMIT;").split('\n').includes('t');
 assert.equal(await resolvePrivateInboundProtectedScope(pending.e,scopeLookup,instance2),true);
 assert.equal(await resolvePrivateInboundProtectedScope({...pending.e,contactPhoneRaw:'550000000002'},scopeLookup,instance2),false);
 assert.equal(await resolvePrivateInboundProtectedScope({...pending.e,providerInstanceRef:'99999'},async()=>{throw Error('must not query')},instance2),false);
 assert.equal(await resolvePrivateInboundProtectedScope(pending.e,async()=>{throw Error('unavailable')},instance2),true);
 assert.equal(await resolvePrivateInboundProtectedScope(pending.e,async()=>null,instance2),true);
 assert.equal(sql("SELECT has_function_privilege('authenticated','public.crm_private_document_protected_sender(text,text)','EXECUTE') OR has_function_privilege('anon','public.crm_private_document_protected_sender(text,text)','EXECUTE')"),'f');
 console.log('CRM_CONTACT_SCOPE_PRESERVES_LEGACY_PASS');

 const wrong=prelinkFixture();
 assert.equal(await stagePrivatePrelink({...wrong.e,providerInstanceObserved:false},wrong.ctx,conf,op),false);
 assert.equal(await stagePrivatePrelink({...wrong.e,contactPhoneRaw:'550000000002'},wrong.ctx,conf,op),false);
 sql("UPDATE public.service_conversations SET contact_id="+q(other)+" WHERE id="+q(conv));
 assert.equal(await stagePrivatePrelink(wrong.e,{...wrong.ctx,contactId:other},conf,op),false);
 sql("UPDATE public.service_conversations SET contact_id="+q(contact)+" WHERE id="+q(conv));
 assert.equal(await stagePrivatePrelink(wrong.e,wrong.ctx,conf,op),true);
 wrong.persist();
 assert.equal((await recoverSignedPrivateReplay({...wrong.e,contactPhoneRaw:'550000000002'},conf,op)).state,'pending_reconciliation');
 sql("UPDATE crm_private_documents.access_grants SET revoked_at=NULL WHERE auth_user_id="+q(operator.id)+" AND purpose='ocr';");
 assert.equal((await review(operator,'resolve')).status,200);

 // Prove the exact binding lock conflicts with a second transaction changing
 // the conversation, but does not require any authority-table write grant.
 const child=spawn('docker',['exec','-i',db,'psql','-X','-A','-t','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],{stdio:['pipe','pipe','pipe']});
 const exited=new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve)});
 let output='',errors='';
 child.stderr.on('data',x=>{errors+=String(x)});
 const locked=new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('lock handshake timeout')),10000);
  child.stdout.on('data',x=>{output+=String(x);if(output.includes('CRM_BINDING_LOCK_HELD')){clearTimeout(timer);resolve()}});
  child.once('exit',()=>{clearTimeout(timer);reject(Error('lock process exited '+errors))});
 });
 try{
  child.stdin.write("BEGIN; SET LOCAL ROLE service_role; SELECT crm_private_documents.lock_canonical_binding("+q(a.ctx.receiptId)+");\n\\echo CRM_BINDING_LOCK_HELD\n");
  await locked;assert.match(output,/(^|\n)t\n/);
  assert.throws(()=>sql("BEGIN; SET LOCAL lock_timeout='300ms'; UPDATE public.service_conversations SET contact_id="+q(other)+" WHERE id="+q(conv)+"; COMMIT;"),e=>String(e.stderr).includes('lock timeout'));
 }finally{child.stdin.end("ROLLBACK;\n\\q\n");await exited}
 assert.equal(sql("SELECT contact_id FROM public.service_conversations WHERE id="+q(conv)),contact);
 assert.throws(()=>sql("UPDATE crm_private_documents.provider_contact_authority SET contact_id="+q(other)+" WHERE instance="+q(instance2)),e=>String(e.stderr).includes('Authority is immutable'));

 sql("UPDATE crm_private_documents.provider_contact_authority SET revoked_at=now() WHERE instance="+q(instance2));
 assert.equal((await recoverSignedPrivateReplay(wrong.e,conf,op)).state,'pending_reconciliation');
 assert.equal((await review(operator,'resolve')).status,404);
 assert.equal(sql("SELECT count(*) FROM crm_private_documents.assets WHERE message_id="+q(wrong.ctx.messageId)),'0');
 assert.equal(sql("SELECT has_table_privilege('service_role','crm_private_documents.provider_contact_authority','INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated','crm_private_documents.provider_contact_authority','INSERT,UPDATE,DELETE')"),'f');
 assert.throws(()=>sql("UPDATE crm_private_documents.provider_contact_authority SET revoked_at=NULL WHERE instance="+q(instance2)),e=>String(e.stderr).includes('Authority is immutable'));
 assert.throws(()=>sql("DELETE FROM crm_private_documents.provider_contact_authority WHERE instance="+q(instance2)),e=>String(e.stderr).includes('Authority history must be preserved'));
 console.log('CRM_G2_CANONICAL_LOCK_AND_TERMINAL_REVOCATION_PASS');
 console.log('CRM_G2_PROTECTED_SENDER_AND_PILOT_PASS');


}
