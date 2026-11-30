// Local server-only gateway. Never expose service credentials to the browser.
import {privateRead} from '../../candidates/crm_p3_private_adapters_LAB_ONLY.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const deny=()=>new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
export async function reviewGateway(request,ports,config,mode){
 if(config?.labOnly!==true||config?.enabled!==true||request.method!=='POST')return deny();
 try{
  const auth=request.headers.get('authorization');if(!auth?.startsWith('Bearer ')||auth.length>8192)return deny();
  const raw=await request.text();if(raw.length>1024)return deny();
  const b=JSON.parse(raw);if(Object.keys(b).sort().join(',')!=='asset_id,contact_id,conversation_id,message_id,purpose'||b.purpose!=='ocr'||![b.asset_id,b.contact_id,b.conversation_id,b.message_id].every(uuid))return deny();
  const signal=request.signal,actor=await ports.authenticate(auth,signal);if(!actor)return deny();
  const check=(a,s)=>ports.rpc('crm_p3_lab_review_context',{p_actor:a.userId,p_session:a.sessionId,p_asset:b.asset_id,p_contact:b.contact_id,p_conversation:b.conversation_id,p_message:b.message_id},s);
  if(!await check(actor,signal))return deny();
  if(mode==='authorize')return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
  if(mode!=='read')return deny();
  const bound={...ports,resolve:async(a,id,purpose,s)=>id===b.asset_id&&purpose==='ocr'&&await check(a,s)?ports.resolve(a,id,purpose,s):null};
  return privateRead(new Request('http://127.0.0.1/lab',{method:'POST',headers:{authorization:auth},body:JSON.stringify({asset_id:b.asset_id,purpose:'ocr'}),signal}),config,bound);
 }catch{return deny()}
}
