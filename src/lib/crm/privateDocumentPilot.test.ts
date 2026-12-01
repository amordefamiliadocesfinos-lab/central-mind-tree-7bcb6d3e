import test from 'node:test';
import assert from 'node:assert/strict';
import {createCrmPrivateReviewTransport,CRM_PRIVATE_DOCUMENT_PILOT_ENABLED} from './privateDocumentPilot';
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
