// Shared, server-side implementation extracted from tested P2/P3/pre-P4 candidates.
// Candidate only; not imported by the live Meta connector.
import {readBounded,validateDocument,MAX_BYTES} from './adapters.mjs';
const mimeSet=new Set(['application/pdf','text/plain','image/png','image/jpeg']);
const digits=v=>typeof v==='string'&&/^[0-9]{1,64}$/.test(v);
const mime=v=>String(v??'').split(';')[0].trim().toLowerCase();
export const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');
function hashHex(v){
 if(typeof v!=='string')throw Error('invalid_digest');
 if(/^[a-fA-F0-9]{64}$/.test(v))return v.toLowerCase();
 if(!/^[A-Za-z0-9+/]{43}=$/.test(v))throw Error('invalid_digest');
 return Array.from(atob(v),x=>x.charCodeAt(0).toString(16).padStart(2,'0')).join('');
}
function check(s){if(s.aborted)throw Error('cancelled')}
function mediaUrl(value){
 if(typeof value!=='string'||value.length>4096)throw Error('invalid_media_url');
 const u=new URL(value);
 // Deliberately conservative provider host allowlist, subject to real P4 proof.
 if(u.protocol!=='https:'||u.hostname!=='lookaside.fbsbx.com'||u.port||u.username||u.password||u.hash)throw Error('invalid_media_url');
 return u;
}
export function createMetaBoundedDownload(config,fetcher){
 // Explicit candidate activation only; fetch is supplied by trusted server/test.
 if((config?.labOnly!==true&&config?.serverCandidate!==true)||config?.enabled!==true||typeof fetcher!=='function'||!digits(config.phoneNumberId)||!/^v[0-9]{1,3}\.[0-9]{1,2}$/.test(config.graphVersion??'')||typeof config.accessToken!=='string'||!config.accessToken||/[\r\n]/.test(config.accessToken))throw Error('disabled_or_invalid_config');
 return async function download(event,outer){
  if(event?.provider!=='meta'||event.direction!=='inbound'||event.sender!=='customer'||event.instance!==config.phoneNumberId||!digits(event.mediaId)||!mimeSet.has(event.mime))throw Error('invalid_verified_event');
  const signal=AbortSignal.any([outer??new AbortController().signal,AbortSignal.timeout(12000)]);
  const request=async u=>{check(signal);return fetcher(u,{method:'GET',redirect:'error',cache:'no-store',signal,headers:{Authorization:'Bearer '+config.accessToken,Accept:'*/*'}})};
  const graph=new URL('https://graph.facebook.com/'+config.graphVersion+'/'+event.mediaId);
  graph.searchParams.set('phone_number_id',config.phoneNumberId);
  let metaBytes,bytes,metaResponse,mediaResponse;
  try{
   metaResponse=await request(graph);
   if(mime(metaResponse.headers.get('content-type'))!=='application/json')throw Error('invalid_metadata');
   metaBytes=await readBounded(metaResponse,signal,16384);
   const m=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(metaBytes));
   if(m.id!==event.mediaId||m.messaging_product!=='whatsapp'||mime(m.mime_type)!==event.mime||!Number.isSafeInteger(m.file_size)||m.file_size<1||m.file_size>MAX_BYTES)throw Error('invalid_metadata');
   const expected=hashHex(m.sha256);
   mediaResponse=await request(mediaUrl(m.url));
   if(mime(mediaResponse.headers.get('content-type'))!==event.mime)throw Error('invalid_mime');
   bytes=await readBounded(mediaResponse,signal,m.file_size);
   if(bytes.length!==m.file_size||await digest(bytes)!==expected)throw Error('invalid_integrity');
   validateDocument(bytes,event.mime,{...config,allowImages:true});check(signal);
   return new Response(bytes.slice(),{headers:{'Content-Type':event.mime,'Content-Length':String(bytes.length),'Cache-Control':'no-store'}});
  }finally{metaBytes?.fill(0);bytes?.fill(0);for(const res of [metaResponse,mediaResponse])if(res?.body&&!res.body.locked)await res.body.cancel().catch(()=>{});}
 };
}
