import test from 'node:test';
import { historicalAttachmentReference, createHistoricalDocumentTransport } from './historicalDocumentReview';
import { projectCrmDocumentEvidence, sameCrmDocumentScope, describeCrmDocumentNextStep } from './privateDocumentAssistantEvidence';
import assert from 'node:assert/strict';
import {canReviewPrivateConversationAttachment,createCrmPrivateReviewTransport,CRM_PRIVATE_DOCUMENT_PILOT_ENABLED} from './privateDocumentPilot';
const uid=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={contactId:uid(1),conversationId:uid(2),messageId:uid(3)},signal=new AbortController().signal;
const defaults={projectUrl:'https://fixture.supabase.co',publishableKey:'synthetic-public',getToken:async()=> 'synthetic-user'};
test('authorized client release; transport still makes no token or network calls when disabled',async()=>{
 assert.equal(CRM_PRIVATE_DOCUMENT_PILOT_ENABLED,true);
 let calls=0;const api=createCrmPrivateReviewTransport({...defaults,enabled:false,getToken:async()=>{calls++;return null},request:async()=>{calls++;throw Error('no call')}});
 await assert.rejects(()=>api.resolve(scope,signal));assert.equal(calls,0);
});
test('resolve only returns scoped asset and read uses fixed endpoint and purpose',async()=>{
 const calls:any[]=[];const api=createCrmPrivateReviewTransport({...defaults,enabled:true,request:async(url,opts)=>{calls.push([String(url),opts]);return calls.length===1?Response.json({asset_id:uid(4)}):new Response(null,{status:204})}});
 const ctx=await api.resolve(scope,signal);assert.deepEqual(ctx,{...scope,assetId:uid(4)});assert.equal((await api.request('authorize',ctx!,signal)).status,204);
 assert.ok(calls.every(x=>x[0]==='https://fixture.supabase.co/functions/v1/crm-private-document-review'&&x[1].redirect==='error'&&x[1].cache==='no-store'));
 assert.deepEqual(JSON.parse(calls[1][1].body),{action:'authorize',contact_id:scope.contactId,conversation_id:scope.conversationId,message_id:scope.messageId,purpose:'ocr',asset_id:uid(4)});
});
test('reject invalid project, context, missing token and response URL',async()=>{
 const disabled=async()=>{throw Error('unexpected request')};
 await assert.rejects(()=>createCrmPrivateReviewTransport({...defaults,enabled:true,projectUrl:'https://example.org',request:disabled}).resolve(scope,signal));
 await assert.rejects(()=>createCrmPrivateReviewTransport({...defaults,enabled:true,getToken:async()=>null,request:disabled}).resolve(scope,signal));
 await assert.rejects(()=>createCrmPrivateReviewTransport({...defaults,enabled:true,request:disabled}).resolve({...scope,messageId:'arbitrary-url'},signal));
 const api=createCrmPrivateReviewTransport({...defaults,enabled:true,request:async()=>Response.json({asset_id:uid(4),url:'https://example.org/file'})});
 assert.equal(await api.resolve(scope,signal),null);
});

test('document handoff projects only approved fields with provenance and correct scope',()=>{
 const evidence=projectCrmDocumentEvidence(scope,{authority:'consultivo_nao_homologado',documentKind:'Comprovante de pagamento',partial:false,textPages:[{text:'raw private document'}],hints:[
  {label:'Valor declarado no comprovante',value:'R$ 123,45',page:1,line:2,source:'pdf_text'},
  {label:'Conta',value:'0000000',page:1,line:5,source:'pdf_text'},
  {label:'CNPJ do recebedor',value:'00.000.000/0001-00',page:1,line:4,source:'pdf_text'},
  {label:'Produto',value:'Trufas',page:0,line:1,source:'ocr'}
 ]});
 assert.ok(evidence);assert.equal(evidence.fields.length,1);assert.equal(evidence.fields[0].value,'R$ 123,45');assert.equal(evidence.fields[0].line,2);
 assert.ok(!JSON.stringify(evidence).includes('raw private document'));assert.ok(!evidence.fields.some(field => field.label === 'Conta' || field.value === '0000000'));
 assert.equal(sameCrmDocumentScope(evidence,scope),true);
 assert.equal(sameCrmDocumentScope(evidence,{...scope,messageId:uid(9)}),false);
 assert.match(describeCrmDocumentNextStep(evidence),/não confirma quitação/);
 assert.equal(projectCrmDocumentEvidence(scope,{authority:'verified',documentKind:'Pedido',hints:[]}),null);
});

test('conversation review offers a lookup only for inbound supported attachments without public URL',()=>{
 const base={sender:'customer',message_type:'document',media_mime_type:'application/pdf',media_url:null};
 assert.equal(canReviewPrivateConversationAttachment(base),true);
 assert.equal(canReviewPrivateConversationAttachment({...base,message_type:'image',media_mime_type:'image/jpeg'}),true);
 assert.equal(canReviewPrivateConversationAttachment({...base,media_mime_type:null}),true);
 for(const change of [{sender:'agent'},{message_type:'audio'},{media_url:'https://example.test/legacy.pdf'},{media_mime_type:'application/zip'},{message_type:'image',media_mime_type:'image/gif'}]){
   assert.equal(canReviewPrivateConversationAttachment({...base,...change}),false);
 }
});

test('historical media accepts only the official existing public media path and supported format',()=>{
 const base={sender:'customer',message_type:'document',media_mime_type:'application/pdf',media_url:defaults.projectUrl+'/storage/v1/object/public/media/whatsapp/a.pdf'};
 assert.ok(historicalAttachmentReference(defaults.projectUrl,base));
 for(const url of ['https://other.supabase.co/storage/v1/object/public/media/a.pdf',defaults.projectUrl+'/storage/v1/object/public/crm-documents-private/a.pdf',defaults.projectUrl+'/storage/v1/object/public/media/../a.pdf',defaults.projectUrl+'/storage/v1/object/public/media/a%2Fb.pdf',base.media_url+'?token=abc',base.media_url+'#x',null]){
   assert.equal(historicalAttachmentReference(defaults.projectUrl,{...base,media_url:url}),null);
 }
 assert.equal(historicalAttachmentReference(defaults.projectUrl,{...base,sender:'agent'}),null);
 assert.equal(historicalAttachmentReference(defaults.projectUrl,{...base,media_mime_type:'application/zip'}),null);
});
test('historical transport reads only the verified scoped reference, no bearer or redirects; permission loss denies',async()=>{
 const url=defaults.projectUrl+'/storage/v1/object/public/media/whatsapp/a.pdf';
 let row:{sender:string;message_type:string;media_mime_type:string;media_url:string;actorId:string}|null={sender:'customer',message_type:'document',media_mime_type:'application/pdf',media_url:url,actorId:uid(7)};
 let calls=0;
 const api=createHistoricalDocumentTransport({projectUrl:defaults.projectUrl,scope,verify:async()=>row,request:async(input,init)=>{
   calls++;assert.equal(String(input),url);assert.equal(init?.credentials,'omit');assert.equal(init?.redirect,'error');assert.equal(init?.cache,'no-store');assert.equal(init?.headers,undefined);
   return new Response('%PDF-1.4',{headers:{'content-type':'application/pdf'}});
 }});
 const ctx=await api.resolve(scope,signal);assert.ok(ctx);assert.equal(ctx.assetId,scope.messageId);assert.equal(calls,0);
 assert.equal((await api.request('read',{...ctx,messageId:uid(99)},signal)).status,404);assert.equal(calls,0);
 assert.equal((await api.request('authorize',ctx,signal)).status,204);assert.equal(calls,0);
 assert.equal((await api.request('read',ctx,signal)).status,200);assert.equal(calls,1);
 row={...row!,media_url:url.replace('a.pdf','b.pdf')};assert.equal((await api.request('read',ctx,signal)).status,404);
 row={...row!,media_url:url,actorId:uid(8)};assert.equal((await api.request('authorize',ctx,signal)).status,404);
 row=null;assert.equal((await api.request('read',ctx,signal)).status,404);assert.equal(calls,1);
 const evidence=projectCrmDocumentEvidence(scope,{authority:'consultivo_nao_homologado',documentKind:'Pedido',hints:[{label:'Produto',value:'Trufas',page:1,line:1,source:'pdf_text'}]},'historical_reference');
 assert.equal(evidence?.origin,'historical_reference');
});
