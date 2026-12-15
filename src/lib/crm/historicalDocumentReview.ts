import type { CrmPrivateReviewScope, CrmPrivateReviewContext, CrmPrivateReviewMode } from './privateDocumentPilot';

export type HistoricalAttachment = {sender:string;message_type:string;media_url?:string|null;media_mime_type?:string|null};
type HistoricalReference = {url:string;mime:string;actorId:string};
const uuid=(v:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
/** Only existing canonical legacy media URLs in this exact project's public media bucket.
 * No arbitrary external URL, signed URL, private-bucket URL or fallback after private denial. */
export function historicalAttachmentReference(projectUrl:string, m:HistoricalAttachment) {
 if(m.sender!=='customer'||!m.media_url)return null;
 const mime=m.media_mime_type?.split(';')[0].trim().toLowerCase();
 if(!((['document','file'].includes(m.message_type)&&mime==='application/pdf')||
     (m.message_type==='image'&&['image/jpeg','image/png'].includes(mime??''))))return null;
 try{
  const project=new URL(projectUrl), url=new URL(m.media_url);
  const prefix='/storage/v1/object/public/media/';
  if(project.protocol!=='https:'||! /^[a-z0-9]+\.supabase\.co$/.test(project.hostname)||project.port||project.username||project.password||project.pathname!=='/'||project.search||project.hash)return null;
  if(url.origin!==project.origin||url.username||url.password||url.search||url.hash||!url.pathname.startsWith(prefix))return null;
  // Reject traversal, encoded separators and ambiguous normalization before any fetch.
  const raw=m.media_url.slice(project.origin.length);
  if(!raw.startsWith(prefix)||raw!==url.pathname)return null;
  const key=raw.slice(prefix.length);
  if(!key||key.length>1024||key.split('/').some(part=>!part||! /^[A-Za-z0-9_.-]+$/.test(part)||part==='.'||part==='..'))return null;
  return {url:url.href,mime:mime!};
 }catch{return null}
}
const same=(a:CrmPrivateReviewScope,b:CrmPrivateReviewScope)=>a.contactId===b.contactId&&a.conversationId===b.conversationId&&a.messageId===b.messageId;
const deny=()=>new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
/** Keep the authenticated user and final session checks around two independent,
 * exactly scoped RLS reads. Neither result alone authorizes an attachment. */
export async function verifyHistoricalScope(scope:CrmPrivateReviewScope,signal:AbortSignal,ports:{
 getActor:()=>Promise<string|null>;
 readConversation:(scope:CrmPrivateReviewScope,signal:AbortSignal)=>Promise<boolean>;
 readMessage:(scope:CrmPrivateReviewScope,signal:AbortSignal)=>Promise<HistoricalAttachment|null>;
 getSessionActor:()=>Promise<string|null>;
}):Promise<(HistoricalAttachment&{actorId:string})|null>{
 if(signal.aborted||!Object.values(scope).every(uuid))return null;
 const actorId=await ports.getActor();
 if(!actorId||!uuid(actorId)||signal.aborted)return null;
 const [conversation,message]=await Promise.all([ports.readConversation(scope,signal),ports.readMessage(scope,signal)]);
 if(!conversation||!message||signal.aborted)return null;
 const sessionActor=await ports.getSessionActor();
 if(sessionActor!==actorId||signal.aborted)return null;
 return {...message,actorId};
}
type HistoricalReadTiming=(name:'Validação da referência'|'Resposta do armazenamento',ms:number)=>void;
/** Browser consultive transport for already accessible legacy references only.
 * verify uses authenticated CRM RLS reads of the exact conversation/message.
 * assetId is a local correlation key equal to messageId, not a private DB asset.
 * The private resolver is never called or bypassed by this path. */
export function createHistoricalDocumentTransport(options:{
 projectUrl:string; scope:CrmPrivateReviewScope;
 verify:(scope:CrmPrivateReviewScope,signal:AbortSignal)=>Promise<(HistoricalAttachment&{actorId:string})|null>;
 request?:typeof fetch;
}){
 const fixed={...options.scope};let reference:HistoricalReference|null=null;
 async function current(scope:CrmPrivateReviewScope,signal:AbortSignal){
  if(signal.aborted||!same(fixed,scope)||!Object.values(fixed).every(uuid))return null;
  const row=await options.verify(fixed,signal);
  if(signal.aborted||!row||!uuid(row.actorId))return null;
  const ref=historicalAttachmentReference(options.projectUrl,row);
  if(!ref)return null;
  const next={...ref,actorId:row.actorId};
  if(reference&&(reference.url!==next.url||reference.mime!==next.mime||reference.actorId!==next.actorId))return null;
  return next;
 }
 return {
  async resolve(scope:CrmPrivateReviewScope,signal:AbortSignal):Promise<CrmPrivateReviewContext|null>{
   const next=await current(scope,signal);if(!next)return null;
   reference=next;return {...fixed,assetId:fixed.messageId};
  },
  async request(mode:CrmPrivateReviewMode,ctx:CrmPrivateReviewContext,signal:AbortSignal,observeRead?:HistoricalReadTiming):Promise<Response>{
   if(!reference||ctx.assetId!==fixed.messageId||!['read','authorize'].includes(mode))return deny();
   const verifyStarted=performance.now();
   const ref=await current(ctx,signal);if(mode==='read')observeRead?.('Validação da referência',performance.now()-verifyStarted);
   if(!ref)return deny();
   if(mode==='authorize')return new Response(null,{status:204});
   // The historical reference is already public in the legacy system; never attach session credentials.
   const fetchStarted=performance.now();
   const response=await (options.request??fetch)(ref.url,{method:'GET',signal,credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
   observeRead?.('Resposta do armazenamento',performance.now()-fetchStarted);
   const mime=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
   const length=Number(response.headers.get('content-length'));
   if(!response.ok||!response.body||mime!==ref.mime||length>5242880||signal.aborted){await response.body?.cancel().catch(()=>{});return deny()}
   return response; // Existing panel enforces the streaming byte limit and validates actual format.
  }
 };
}
