import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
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
