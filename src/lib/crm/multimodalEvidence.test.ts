import {test} from 'node:test';
import assert from 'node:assert/strict';
import {updateMediaEvidence,visibleMediaEvidence,retainAvailableMediaEvidence} from './multimodalEvidence';
import type {CrmAudioEvidence} from './audioReview';
const attendance={contactId:'contact',conversationId:'conversation',knownConversationId:'conversation'};
const scope={contactId:attendance.contactId,conversationId:attendance.conversationId,messageId:'audio-a'};
const audio:CrmAudioEvidence={...scope,transcript:'Trufas',origin:'operator_transcription',topics:[]};
const video:CrmAudioEvidence={...audio,messageId:'video-a',modality:'video',transcript:'',frames:[{seconds:4,text:'Pedido',confidence:90}]};
test('MM04 audio and video coexist; removal is exact and independent',()=>{
 let slots=updateMediaEvidence([],attendance,scope,audio);
 slots=updateMediaEvidence(slots,attendance,video,video);
 assert.deepEqual(slots,[audio,video]);
 assert.deepEqual(updateMediaEvidence(slots,attendance,scope,null),[video]);
 assert.deepEqual(updateMediaEvidence(slots,attendance,video,null),[audio]);
});
test('MM04 replacement of same modality is bounded and late removal cannot erase newer evidence',()=>{
 const later={...audio,messageId:'audio-b'};
 const slots=updateMediaEvidence([audio,video],attendance,later,later);
 assert.deepEqual(slots,[video,later]);
 assert.deepEqual(updateMediaEvidence(slots,attendance,scope,null),slots);
});
test('MM04 wrong contact, conversation or source cannot create visible evidence',()=>{
 assert.deepEqual(visibleMediaEvidence([audio,video],{...attendance,contactId:'other'}),[]);
 assert.deepEqual(visibleMediaEvidence([audio,video],{...attendance,knownConversationId:'other'}),[]);
 assert.deepEqual(updateMediaEvidence([],attendance,scope,video),[]);
 assert.deepEqual(updateMediaEvidence([],attendance,{...scope,conversationId:'other'},audio),[]);
});
test('MM04 removed or incompatible media disappears without erasing valid other source',()=>{
 const project='https://example.supabase.co';
 const m={id:video.messageId,conversation_id:video.conversationId,sender:'customer',message_type:'video',media_url:project+'/storage/v1/object/public/media/video.mp4',media_mime_type:'video/mp4'};
 assert.deepEqual(retainAvailableMediaEvidence([audio,video],project,[m]),[video]);
 assert.deepEqual(retainAvailableMediaEvidence([video],project,[{...m,message_type:'audio'}]),[]);
 assert.deepEqual(retainAvailableMediaEvidence([video],project,[{...m,media_url:'https://other.example/video.mp4'}]),[]);
});
