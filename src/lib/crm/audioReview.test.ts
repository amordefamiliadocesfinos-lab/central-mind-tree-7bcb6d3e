import {test} from 'node:test';
import assert from 'node:assert/strict';
import {audioAttachmentReference,projectAudioEvidence,sameAudioScope,sameAudioReference,verifyHistoricalScope,localAudioAvailability,recognizeLocalAudio,readAudioBytes,CRM_AUDIO_MAX_BYTES,audioReviewErrorMessage,prioritizeLatestAudioReview} from './audioReview';
const project='https://example.supabase.co';
const row={sender:'customer',message_type:'audio',media_mime_type:'audio/ogg; codecs=opus',media_url:project+'/storage/v1/object/public/media/whatsapp/a.ogg'};
const scope={contactId:'10000000-0000-4000-8000-000000000001',conversationId:'10000000-0000-4000-8000-000000000002',messageId:'10000000-0000-4000-8000-000000000003'};
const ref={url:row.media_url,mime:'audio/ogg',actorId:scope.contactId};
test('MM02 exact legacy reference and scope',()=>{
 assert.equal(audioAttachmentReference(project,row)?.mime,'audio/ogg');
 for(const patch of [{sender:'agent'},{message_type:'video'},{media_mime_type:'image/png'},{media_url:'https://outside.test/a.ogg'},{media_url:row.media_url+'?token=x'},{media_url:project+'/storage/v1/object/public/media/a/%2e%2e/b.ogg'},{media_url:project+'/storage/v1/object/sign/private/a.ogg'}])assert.equal(audioAttachmentReference(project,{...row,...patch}),null);
 assert.equal(sameAudioScope(scope,{...scope,messageId:scope.contactId}),false);
 assert.equal(sameAudioReference(ref,{...ref,actorId:scope.messageId}),false);
});
test('MM02 literal reviewed evidence, no invented quantities or payment',()=>{
 const literal='Quero consultar trufas. Qual o valor? Não paguei.';
 const e=projectAudioEvidence(scope,literal,'operator_transcription');
 assert.equal(e?.transcript,literal);assert.equal(e?.origin,'operator_transcription');
 assert.deepEqual(e?.topics.map(t=>t.excerpt),['Quero consultar trufas.','Qual o valor?']);
 assert.equal(projectAudioEvidence(scope,'  ','local_recognition'),null);
 assert.equal(projectAudioEvidence(scope,'a'.repeat(8001),'local_recognition'),null);
 assert.equal(projectAudioEvidence({...scope,messageId:'wrong'},literal,'local_recognition'),null);
});
test('MM02 bounded read without credentials or redirect',async()=>{
 let checked=false;
 const bytes=await readAudioBytes(ref,new AbortController().signal,async(url,opts)=>{checked=true;assert.equal(url,ref.url);assert.equal(opts?.credentials,'omit');assert.equal(opts?.redirect,'error');return new Response(new Uint8Array([1,2]),{headers:{'content-type':'audio/ogg'}})});
 assert.equal(checked,true);assert.equal(bytes.byteLength,2);
 await assert.rejects(readAudioBytes(ref,new AbortController().signal,async()=>new Response('x',{headers:{'content-type':'audio/ogg','content-length':String(CRM_AUDIO_MAX_BYTES+1)}})));
 await assert.rejects(readAudioBytes(ref,new AbortController().signal,async()=>new Response('x',{headers:{'content-type':'text/html'}})));
});
test('MM02 native recognition is local and receives only explicit media track',async()=>{
 const track={kind:'audio',readyState:'live',stop(){}};
 let ended:()=>void=()=>{},stopped=false;
 const source={buffer:null,onended:null as null|(()=>void),connect(){},disconnect(){},start(){queueMicrotask(()=>source.onended?.())},stop(){}};
 const destination={stream:{getAudioTracks:()=>[track],getTracks:()=>[track]},disconnect(){}};
 const ctx={createBufferSource:()=>source,createMediaStreamDestination:()=>destination} as unknown as AudioContext;
 class Fake{
  static available=async(o:unknown)=>{assert.deepEqual(o,{langs:['pt-BR'],processLocally:true});return 'available'};
  processLocally=false;lang='';continuous=false;interimResults=true;
  onstart:any;onend:any;onerror:any;onresult:any;
  start(t:unknown){assert.equal(t,track);assert.equal(this.processLocally,true);assert.equal(this.lang,'pt-BR');this.onstart();ended=()=>this.onend?.()}
  stop(){this.onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:'Quero trufas'}}]});ended()}
  abort(){stopped=true}
 }
 assert.equal(await recognizeLocalAudio(ctx,{duration:1} as AudioBuffer,new AbortController().signal,Fake as any),'Quero trufas');
 assert.equal(stopped,true);
 class Unsupported extends Fake{static available=async()=> 'unavailable';start(){throw Error('must not start')}}
 await assert.rejects(recognizeLocalAudio(ctx,{duration:1} as AudioBuffer,new AbortController().signal,Unsupported as any),/local_unavailable/);
 assert.equal(await localAudioAvailability(null),'unsupported');
});

test('MM02 exact authenticated scope and revocation',async()=>{
 const signal=new AbortController().signal;
 const ports={getActor:async()=>scope.contactId,readConversation:async()=>true,readMessage:async()=>row,getSessionActor:async()=>scope.contactId};
 assert.equal((await verifyHistoricalScope(scope,signal,ports))?.actorId,scope.contactId);
 assert.equal(await verifyHistoricalScope(scope,signal,{...ports,readConversation:async()=>false}),null);
 assert.equal(await verifyHistoricalScope(scope,signal,{...ports,readMessage:async()=>null}),null);
 assert.equal(await verifyHistoricalScope(scope,signal,{...ports,getSessionActor:async()=>scope.messageId}),null);
 const ctl=new AbortController();ctl.abort();assert.equal(await verifyHistoricalScope(scope,ctl.signal,ports),null);
});

test('R02 error diagnostics are specific and never expose raw browser messages',()=>{
 assert.match(audioReviewErrorMessage('recognition',Error('recognition_permission')),/permissões/);
 assert.match(audioReviewErrorMessage('decode',Error('private URL or token')),/decodificar/);
 assert.doesNotMatch(audioReviewErrorMessage('decode',Error('private URL or token')),/private|token/);
 assert.match(audioReviewErrorMessage('recognition',Error('recognition_no_speech')),/fala suficiente/);
});
test('R02 retry fresh track once after premature end, never on permission failure',async()=>{
 let attempts=0,stopped=0,retries=0;
 const tracks:object[]=[];
 const ctx={createBufferSource:()=>{const source={buffer:null,onended:null as null|(()=>void),connect(){},disconnect(){},start(){queueMicrotask(()=>source.onended?.())},stop(){}};return source},createMediaStreamDestination:()=>{const track={kind:'audio',readyState:'live',stop(){stopped++}};tracks.push(track);return {stream:{getAudioTracks:()=>[track],getTracks:()=>[track]},disconnect(){}}}} as unknown as AudioContext;
 class Fake{
  static available=async()=> 'available';
  processLocally=false;lang='';continuous=false;interimResults=true;
  onstart:any;onend:any;onerror:any;onresult:any;
  start(t:unknown){attempts++;assert.equal(t,tracks[attempts-1]);if(attempts===1){this.onend();return}this.onstart()}
  stop(){this.onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:'Teste de fala'}}]});this.onend()}
  abort(){}
 }
 assert.equal(await recognizeLocalAudio(ctx,{duration:1} as AudioBuffer,new AbortController().signal,Fake as any,()=>retries++),'Teste de fala');
 assert.equal(attempts,2);assert.equal(retries,1);assert.equal(stopped,2);
 class Denied extends Fake{start(){attempts++;this.onerror({error:'not-allowed'})}}
 await assert.rejects(recognizeLocalAudio(ctx,{duration:1} as AudioBuffer,new AbortController().signal,Denied as any,()=>retries++),/recognition_permission/);
 assert.equal(attempts,3);assert.equal(retries,1);assert.equal(stopped,3);
});
test('R02 prioritizes only the latest eligible inbound audio of the exact loaded attendance',()=>{
 const m={...row,id:'a',conversation_id:'v'};
 const check=(messages:typeof m[],channel='whatsapp',loading=false,known='v')=>prioritizeLatestAudioReview(project,'v',known,channel,loading,messages);
 assert.equal(check([m]),'a');assert.equal(check([m,{...m,id:'b',sender:'agent'}]),null);
 assert.equal(check([m],'instagram'),null);assert.equal(check([m],'whatsapp',true),null);assert.equal(check([m],'whatsapp',false,'other'),null);
 assert.equal(check([{...m,media_url:'https://outside.test/a.ogg'}]),null);
});

test('R03 preserves cumulative interim draft without duplicating superseded words',async()=>{
 const track={kind:'audio',readyState:'live',stop(){}};
 const source={buffer:null,onended:null as null|(()=>void),connect(){},disconnect(){},start(){queueMicrotask(()=>source.onended?.())},stop(){}};
 const dest={channelCount:2,stream:{getAudioTracks:()=>[track],getTracks:()=>[track]},disconnect(){}};
 const ctx={createBufferSource:()=>source,createMediaStreamDestination:()=>dest} as unknown as AudioContext;
 let partial=0;
 class Fake{
  static available=async()=> 'available';
  processLocally=false;lang='';continuous=false;interimResults=false;
  onstart:any;onend:any;onerror:any;onresult:any;
  start(t:unknown){assert.equal(t,track);assert.equal(dest.channelCount,1);assert.equal(this.interimResults,true);this.onstart()}
  stop(){
   this.onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:'Quero trufas'}},{isFinal:false,0:{transcript:'entrega'}}]});
   this.onresult({resultIndex:1,results:[{isFinal:true,0:{transcript:'Quero trufas'}},{isFinal:false,0:{transcript:'entrega amanhã'}}]});
   this.onend();
  }
  abort(){}
 }
 assert.equal(await recognizeLocalAudio(ctx,{duration:1} as AudioBuffer,new AbortController().signal,Fake as any,undefined,()=>partial++),'Quero trufas\nentrega amanhã');
 assert.equal(partial,1);
});
test('R03 retries empty completed recognition and reports empty after both attempts',async()=>{
 let attempts=0,retries=0;
 const track={kind:'audio',readyState:'live',stop(){}};
 const ctx={createBufferSource:()=>{const s={buffer:null,onended:null as null|(()=>void),connect(){},disconnect(){},start(){queueMicrotask(()=>s.onended?.())},stop(){}};return s},createMediaStreamDestination:()=>({channelCount:2,stream:{getAudioTracks:()=>[track],getTracks:()=>[track]},disconnect(){}})} as unknown as AudioContext;
 class Fake{
  static available=async()=> 'available';
  processLocally=false;lang='';continuous=false;interimResults=false;
  onstart:any;onend:any;onerror:any;onresult:any;
  start(){attempts++;this.onstart()}
  stop(){this.onend()}
  abort(){}
 }
 await assert.rejects(recognizeLocalAudio(ctx,{duration:1} as AudioBuffer,new AbortController().signal,Fake as any,()=>retries++),/recognition_empty/);
 assert.equal(attempts,2);assert.equal(retries,1);
});
test('R03 permission errors never release interim text to the operator',async()=>{
 const track={kind:'audio',readyState:'live',stop(){}};
 const source={buffer:null,onended:null as null|(()=>void),connect(){},disconnect(){},start(){queueMicrotask(()=>source.onended?.())},stop(){}};
 const ctx={createBufferSource:()=>source,createMediaStreamDestination:()=>({stream:{getAudioTracks:()=>[track],getTracks:()=>[track]},disconnect(){}})} as unknown as AudioContext;
 let partial=0;
 class Fake{
  static available=async()=> 'available';
  processLocally=false;lang='';continuous=false;interimResults=false;
  onstart:any;onend:any;onerror:any;onresult:any;
  start(){this.onstart()}
  stop(){this.onresult({resultIndex:0,results:[{isFinal:false,0:{transcript:'rascunho'}}]});this.onerror({error:'not-allowed'})}
  abort(){}
 }
 await assert.rejects(recognizeLocalAudio(ctx,{duration:1} as AudioBuffer,new AbortController().signal,Fake as any,undefined,()=>partial++),/recognition_permission/);
 assert.equal(partial,0);
});
