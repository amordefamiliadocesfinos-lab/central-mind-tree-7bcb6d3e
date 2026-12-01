// Concrete ports, local synthetic lab only. Never imported by the deployed CRM.
import {createHmac,timingSafeEqual} from 'node:crypto';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function createLabPorts(config){
  if(process.env.CRM_P3_LAB_ONLY!=='YES'||config.labOnly!==true||['SUPABASE_ACCESS_TOKEN','SUPABASE_DB_URL','SUPABASE_PROJECT_REF','SUPABASE_SERVICE_ROLE_KEY'].some(k=>process.env[k]))throw Error('lab only');
  const base=new URL(config.api);if(base.protocol!=='http:'||base.hostname!=='127.0.0.1'||base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw Error('loopback only');
  if(!config.anon||!config.service||config.anon===config.service||!config.fixtureSecret)throw Error('lab credentials');
  const request=(path,options={},token=config.service)=>fetch(new URL(path,base),{...options,redirect:'error',headers:{apikey:token===config.service?config.service:config.anon,authorization:'Bearer '+token,...options.headers}});
  const rpc=async(name,body,signal)=>{const res=await request('/rest/v1/rpc/'+name,{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});if(!res.ok)throw Error('rpc failed');return res.status===204?null:res.json()};
  const storage=key=>{if(!uuid(key))throw Error('invalid key');return '/storage/v1/object/crm-documents-private/'+key};
  // Fixture bytes are indexed by exact provider id. No URL accepted, no real Meta calls.
  const media=new Map();
  return {
    async acceptSignedFixture(raw,signature,bytes){
      const expected=createHmac('sha256',config.fixtureSecret).update(raw).digest('hex');
      if(!/^sha256=[a-f0-9]{64}$/.test(signature)||!timingSafeEqual(Buffer.from(signature.slice(7),'hex'),Buffer.from(expected,'hex')))return false;
      const e=JSON.parse(raw);
      if(![e.receiptId,e.messageId,e.conversationId,e.contactId].every(uuid)||e.provider!=='meta'||e.direction!=='inbound'||e.sender!=='customer'||!(['application/pdf','text/plain'].includes(e.mime)||(config.allowImages===true&&['image/png','image/jpeg'].includes(e.mime)))||![e.instance,e.externalMessageId,e.mediaId].every(v=>typeof v==='string'&&v.length>0&&v.length<=256))return false;
      const ok=await rpc('crm_p3_lab_record_receipt',{p_id:e.receiptId,p_instance:e.instance,p_external:e.externalMessageId,p_media:e.mediaId,p_message:e.messageId,p_conversation:e.conversationId,p_contact:e.contactId,p_mime:e.mime});
      if(ok)media.set(e.receiptId,{mediaId:e.mediaId,mime:e.mime,bytes:bytes.slice()});
      return ok;
    },
    async authenticate(token,signal){
      const res=await request('/auth/v1/user',{signal},token.slice(7));if(!res.ok)return null;
      const user=await res.json();const claims=JSON.parse(Buffer.from(token.slice(7).split('.')[1],'base64url').toString('utf8'));
      if(claims.sub!==user.id||!uuid(user.id)||!uuid(claims.session_id)||claims.is_anonymous)return null;
      return {userId:user.id,sessionId:claims.session_id};
    },
    async resolve(actor,asset,purpose,signal){const rows=await rpc('crm_p2_resolve',{p_actor:actor.userId,p_session:actor.sessionId,p_asset:asset,p_purpose:purpose},signal);return rows.length===1?rows[0]:null},
    storageDownload(key,signal){return request(storage(key).replace('/object/','/object/authenticated/'),{signal})},
    verifiedReceipt(receiptId,signal){return rpc('crm_p3_lab_receipt',{p_receipt:receiptId},signal)},
    reserve(e,signal){return rpc('crm_p3_lab_reserve',{p_receipt:e.receiptId},signal)},
    async providerDownload(e){const m=media.get(e.receiptId);if(!m||m.mediaId!==e.mediaId||m.mime!==e.mime)throw Error('fixture mismatch');return new Response(m.bytes.slice(),{headers:{'Content-Type':m.mime}})},
    async privateUpload(key,bytes,mime,signal){const res=await request(storage(key),{method:'POST',signal,headers:{'Content-Type':mime,'x-upsert':'false'},body:bytes});if(!res.ok)throw Error('upload failed');await res.body?.cancel()},
    finish(e,r,m,signal){return rpc('crm_p3_lab_finish',{p_receipt:e.receiptId,p_asset:r.assetId,p_key:r.objectKey,p_sha:m.sha256,p_bytes:m.bytes,p_mime:m.mime},signal)},
    markForReconciliation(r){return rpc('crm_p3_lab_reconcile',{p_asset:r.assetId,p_key:r.objectKey},AbortSignal.timeout(5000))},
    rpc,
  };
}
