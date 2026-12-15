import {test} from 'node:test';
import assert from 'node:assert/strict';
import {audioAttachmentReference,readAudioBytes} from './audioReview';
import {projectVideoFrame,projectVideoEvidence,validVideoTime,formatVideoTime,recognizeVideoFrame,CRM_VIDEO_MAX_BYTES} from './videoReview';
const project='https://example.supabase.co';
const scope={contactId:'10000000-0000-4000-8000-000000000001',conversationId:'10000000-0000-4000-8000-000000000002',messageId:'10000000-0000-4000-8000-000000000003'};
const row={sender:'customer',message_type:'video',media_url:project+'/storage/v1/object/public/media/v.mp4',media_mime_type:'video/mp4'};
test('MM03 exact eligible video reference; no crossover to audio or arbitrary storage',()=>{
 assert.equal(audioAttachmentReference(project,row,'video')?.mime,'video/mp4');
 assert.equal(audioAttachmentReference(project,row),null);
 for(const patch of [{sender:'agent'},{message_type:'audio'},{media_mime_type:'audio/mpeg'},{media_url:'https://other.example/v.mp4'},{media_url:row.media_url+'?x=1'}])assert.equal(audioAttachmentReference(project,{...row,...patch},'video'),null);
});
test('MM03 temporal source and insufficient OCR abstention',()=>{
 assert.equal(formatVideoTime(12.345),'00:12.345');
 assert.equal(validVideoTime(10,10),false);assert.equal(validVideoTime(120,125),true);assert.equal(validVideoTime(121,125),false);
 assert.equal(projectVideoFrame(3,'texto',59),null);
 assert.equal(projectVideoFrame(3,'   ',99),null);
 assert.equal(projectVideoFrame(3,'---',99),null);
 assert.equal(projectVideoFrame(-1,'texto',90),null);
 assert.deepEqual(projectVideoFrame(2.1239,'  Pedido 123  ',91.2),{seconds:2.123,text:'Pedido 123',confidence:91});
});
test('MM03 reviewed frame-only and speech-only evidence remain distinct',()=>{
 const frame=projectVideoFrame(7,'R$ 20,00',90)!;
 const e=projectVideoEvidence(scope,'','operator_transcription',[frame]);
 assert.equal(e?.modality,'video');assert.equal(e?.transcript,'');assert.deepEqual(e?.frames,[frame]);assert.deepEqual(e?.topics,[]);
 const spoken=projectVideoEvidence(scope,'Não paguei. Qual o valor?','operator_transcription',[]);
 assert.equal(spoken?.transcript,'Não paguei. Qual o valor?');assert.equal(spoken?.frames?.length,0);
 assert.equal(projectVideoEvidence(scope,'','operator_transcription',[]),null);
 assert.equal(projectVideoEvidence(scope,'','operator_transcription',[frame,frame,frame,frame]),null);
 assert.equal(projectVideoEvidence({...scope,messageId:'wrong'},'teste','operator_transcription',[frame]),null);
});
test('MM03 bounded download, no redirect or session credentials',async()=>{
 const ref={url:row.media_url,mime:'video/mp4',actorId:scope.contactId};
 await assert.rejects(readAudioBytes(ref,new AbortController().signal,async()=>new Response('x',{headers:{'content-type':'video/mp4','content-length':String(CRM_VIDEO_MAX_BYTES+1)}}),CRM_VIDEO_MAX_BYTES));
 const bytes=await readAudioBytes(ref,new AbortController().signal,async(_url,opts)=>{assert.equal(opts?.credentials,'omit');assert.equal(opts?.redirect,'error');return new Response(new Uint8Array([1,2]),{headers:{'content-type':'video/mp4'}})},CRM_VIDEO_MAX_BYTES);
 assert.equal(bytes.byteLength,2);
 const ctl=new AbortController();ctl.abort();await assert.rejects(recognizeVideoFrame(bytes,'video/mp4',0,ctl.signal),/video_limit/);
});
