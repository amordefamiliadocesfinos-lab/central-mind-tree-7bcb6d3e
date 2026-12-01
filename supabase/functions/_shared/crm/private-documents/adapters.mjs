// Shared, server-side implementation extracted from tested P2/P3/pre-P4 candidates.
// P3 candidate only: not imported by the live webhook or an Edge Function.
// Activation is explicit and laboratory-scoped. No network URL from a caller.
import {validatePrivateImage} from './image-screening.mjs';
export const MAX_BYTES = 5 * 1024 * 1024;
const MIME = new Set(['application/pdf','text/plain']);
const supported=(mime,config)=>MIME.has(mime)||((config?.labOnly===true||config?.serverCandidate===true)&&config?.allowImages===true&&['image/png','image/jpeg'].includes(mime));
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const id = v => typeof v === 'string' && v.length > 0 && v.length <= 256 && !/[\u0000-\u001f]/.test(v);
const hash = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
const denied = () => new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
const enabled = config => (config?.labOnly === true || config?.serverCandidate === true) && config?.enabled === true;
const check = signal => { if(signal?.aborted) throw new Error('cancelled'); };
const canonicalMime = mime => String(mime??'').split(';')[0].trim().toLowerCase();
export function validateDocument(bytes,mime,config) {
  if(!(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>MAX_BYTES||!supported(mime,config)) throw new Error('invalid_document');
  if(mime==='application/pdf'){
    if(bytes.length<8||!/^%PDF-[12]\.[0-9]/.test(new TextDecoder().decode(bytes.subarray(0,8)))) throw new Error('invalid_pdf_header');
    // Header/footer screening, not a proof of parser safety or authenticity.
    if(!/%%EOF[\t\r\n ]*$/.test(new TextDecoder().decode(bytes.subarray(Math.max(0,bytes.length-2048))))) throw new Error('invalid_pdf_footer');
  }else if(mime==='image/png'||mime==='image/jpeg'){
    validatePrivateImage(bytes,mime);
  }else{
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) throw new Error('invalid_txt');
  }
}
/** Bounded streaming; no arrayBuffer() on a network response of unknown length. */
export async function readBounded(response,signal,limit=MAX_BYTES){
  if(!response?.ok||!response.body||!Number.isSafeInteger(limit)||limit<1||limit>MAX_BYTES) throw new Error('unavailable');
  const announced=response.headers.get('content-length');
  if(announced!==null&&(!/^[0-9]+$/.test(announced)||Number(announced)>limit)) throw new Error('limit');
  const reader=response.body.getReader();const chunks=[];let length=0;
  const cancel=()=>{void reader.cancel().catch(()=>undefined)};
  signal?.addEventListener('abort',cancel,{once:true});
  try{
    for(;;){check(signal);const {done,value}=await reader.read();check(signal);if(done)break;length+=value.byteLength;if(length>limit)throw new Error('limit');chunks.push(value);}
    if(length<1||(announced!==null&&Number(announced)!==length))throw new Error('length');
    const result=new Uint8Array(length);let at=0;for(const chunk of chunks){result.set(chunk,at);at+=chunk.length;}return result;
  }finally{signal?.removeEventListener('abort',cancel);await reader.cancel().catch(()=>undefined);reader.releaseLock();}
}
function boundSignal(outer,ms=15000){
  const controller=new AbortController();const abort=()=>controller.abort();
  if(outer?.aborted)abort();else outer?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,ms);
  return {signal:controller.signal,close:()=>{clearTimeout(timer);outer?.removeEventListener('abort',abort);controller.abort();}};
}
const sameAsset=(a,b)=>!!a&&!!b&&a.object_key===b.object_key&&a.sha256_hex===b.sha256_hex&&a.bytes===b.bytes&&a.mime===b.mime;
const validAsset=(a,config)=>a&&uuid(a.object_key)&&/^[a-f0-9]{64}$/.test(a.sha256_hex)&&Number.isSafeInteger(a.bytes)&&a.bytes>0&&a.bytes<=MAX_BYTES&&supported(a.mime,config);
/** Port authenticate must verify token via Auth and derive user/session from it.
 * resolve is server-only P2 predicate; storageDownload is fixed private bucket.
 * Neither actor, session, path, URL nor contact are accepted in the request.
 */
export async function privateRead(request,config,ports){
  if(!enabled(config)||request.method!=='POST')return denied();
  const scope=boundSignal(request.signal);
  let bytes;
  try{
    const token=request.headers.get('authorization');
    if(!token?.startsWith('Bearer ')||token.length>8192)return denied();
    const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readBounded(new Response(request.body),scope.signal,1024)));
    if(!body||typeof body!=='object'||Object.keys(body).sort().join(',')!=='asset_id,purpose'||!uuid(body.asset_id)||!['read','ocr'].includes(body.purpose))return denied();
    const actor=await ports.authenticate(token,scope.signal);
    if(!actor||!uuid(actor.userId)||!uuid(actor.sessionId))return denied();
    check(scope.signal);
    const first=await ports.resolve(actor,body.asset_id,body.purpose,scope.signal);
    if(!validAsset(first,config))return denied();
    const response=await ports.storageDownload(first.object_key,scope.signal);
    if(canonicalMime(response.headers.get('content-type'))!==first.mime)return denied();
    bytes=await readBounded(response,scope.signal,first.bytes);
    validateDocument(bytes,first.mime,config);
    if(bytes.length!==first.bytes||await hash(bytes)!==first.sha256_hex)return denied();
    const latest=await ports.resolve(actor,body.asset_id,body.purpose,scope.signal);
    check(scope.signal);
    if(!sameAsset(first,latest))return denied();
    // Response bytes copied before clearing temporary buffer; no signed/public URL.
    return new Response(bytes.slice(),{status:200,headers:{'Content-Type':first.mime,'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Content-Disposition':'attachment'}});
  }catch{return denied();}
  finally{bytes?.fill(0);scope.close();}
}
/** Accept only a receipt already verified and bound by the canonical webhook
 * server. reserve/finish are trusted transactional ports, not client inputs.
 * Candidate deliberately never writes service_messages or uses public fallback.
 * The integration must verify Meta signatures upstream, use exact provider media
 * id and bound receipt, reserve atomically, and compensate orphans on failure.
 */
export async function privateInbound(receiptId,config,ports,signal){
  if(!enabled(config)||!uuid(receiptId))return {state:'disabled'};
  const scope=boundSignal(signal);let reservation,bytes;
  try{
    const event=await ports.verifiedReceipt(receiptId,scope.signal);check(scope.signal);
    if(!event||event.receiptId!==receiptId||event.provider!=='meta'||event.direction!=='inbound'||event.sender!=='customer'||!id(event.instance)||!id(event.externalMessageId)||!id(event.mediaId)||!uuid(event.messageId)||!uuid(event.conversationId)||!uuid(event.contactId)||!supported(event.mime,config))return {state:'ignored'};
    reservation=await ports.reserve(event,scope.signal);check(scope.signal);
    if(reservation?.state==='ready')return {state:'existing'};
    if(reservation?.state==='busy')return {state:'pending'};
    if(reservation?.state!=='reserved'||!uuid(reservation.assetId)||!uuid(reservation.objectKey))throw new Error('reservation');
    // Provider port accepts only the verified event (not a URL).
    const response=await ports.providerDownload(event,scope.signal);
    if(canonicalMime(response.headers.get('content-type'))!==event.mime)throw new Error('mime');
    bytes=await readBounded(response,scope.signal);
    validateDocument(bytes,event.mime,config);
    const digest=await hash(bytes);check(scope.signal);
    await ports.privateUpload(reservation.objectKey,bytes,event.mime,scope.signal);check(scope.signal);
    // Atomic finish must check receipt, original message/contact/conversation and reservation version.
    const outcome=await ports.finish(event,reservation,{sha256:digest,bytes:bytes.length,mime:event.mime},scope.signal);
    if(outcome!=='ready')throw new Error('commit');
    return {state:'ready'};
  }catch{
    // Reconciliation is required on uncertain commit; never delete on an ambiguous response.
    if(reservation?.state==='reserved')try{await ports.markForReconciliation(reservation);}catch{/* caller must reconcile stale reservations */}
    return {state:'pending_reconciliation'};
  }finally{bytes?.fill(0);scope.close();}
}
