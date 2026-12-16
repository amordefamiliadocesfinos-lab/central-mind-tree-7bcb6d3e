import {crmContactReadBatches,crmConversationSearchLabel} from './inboxConversationSearch';
import {buildPortfolio,portfolioImageUrl} from './commercialPortfolio';
import { approximateSaleCandidates, matchesSaleProduct, reusableQuoteQuantity, findSalePresentationCandidates, resolveExactSaleCode } from './saleProductSearch';
import { createElement } from 'react';
// Browser SSR entry avoids Node's CommonJS stream dependency in the ESM test bundle.
import { renderToStaticMarkup } from 'react-dom/server.browser';
import { CrmAssistantCard } from '../../components/crm/CrmAssistantCard';
import test from 'node:test';
import { historicalAttachmentReference, createHistoricalDocumentTransport, verifyHistoricalScope } from './historicalDocumentReview';
import { extractCrmQuoteRows, projectCrmDocumentEvidence, sameCrmDocumentScope, describeCrmDocumentNextStep, summarizeCrmDocumentItems, describeCrmDocumentContext, structureCrmDocumentFields, getCrmSaleDocumentReference, getCrmSaleReceiptReference } from './privateDocumentAssistantEvidence';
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
 const measures:Array<{name:string;ms:number}>=[];
 assert.equal((await api.request('read',ctx,signal,(name,ms)=>measures.push({name,ms}))).status,200);assert.equal(calls,1);
 assert.deepEqual(measures.map(m=>m.name),['Validação da referência','Resposta do armazenamento']);
 assert.ok(measures.every(m=>Number.isFinite(m.ms)&&m.ms>=0));
 row={...row!,media_url:url.replace('a.pdf','b.pdf')};assert.equal((await api.request('read',ctx,signal)).status,404);
 row={...row!,media_url:url,actorId:uid(8)};assert.equal((await api.request('authorize',ctx,signal)).status,404);
 row=null;assert.equal((await api.request('read',ctx,signal)).status,404);assert.equal(calls,1);
 const evidence=projectCrmDocumentEvidence(scope,{authority:'consultivo_nao_homologado',documentKind:'Pedido',hints:[{label:'Produto',value:'Trufas',page:1,line:1,source:'pdf_text'}]},'historical_reference');
 assert.equal(evidence?.origin,'historical_reference');
});

test('reviewed item handoff preserves declared quantities, cents, four decimals and source; no raw content',()=>{
 const evidence=projectCrmDocumentEvidence(scope,{authority:'consultivo_nao_homologado',documentKind:'Pedido',hints:[{label:'Valor total',value:'R$ 1.244,90',page:1,line:20,source:'pdf_text'}],documentItems:[
  {product:'Embalagem A',code:'COD001',unit:'PCT',quantity:'100,00',unitPrice:'7,7805',lineTotal:'778,05',source:'pdf_text',page:1,row:5,endLine:7,rowKind:'text',raw:'private'},
  {product:'Embalagem B',code:'COD002',quantity:'60 pct',unitPrice:'7,7805',lineTotal:'466,83',source:'pdf_text',page:1,row:8}
 ]},'historical_reference');
 assert.ok(evidence);assert.equal(evidence.items?.length,2);assert.equal(evidence.items?.[0].endLine,7);assert.equal(evidence.items?.[0].unitPrice,'7,7805');assert.equal(evidence.items?.[1].rowKind,'geometry');
 assert.deepEqual(summarizeCrmDocumentItems(evidence),{count:2,quantities:[{unit:'PCT',quantity:160}],sumCents:124488,declaredCents:124490,differenceCents:2,complete:true,ambiguousTotal:false});
 assert.ok(!JSON.stringify(evidence).includes('"raw"'));
});
test('partial, mixed units and ambiguous totals do not create false reconciliation',()=>{
 const item={product:'Embalagem',quantity:'10',unit:'PCT',unitPrice:'1,00',lineTotal:'10,00',source:'pdf_text',page:1,row:3};
 const data={authority:'consultivo_nao_homologado',documentKind:'Pedido',hints:[{label:'Valor total',value:'20,00',page:1,line:9,source:'pdf_text'}],documentItems:[item,{...item,unit:'KG',row:4},{...item,quantity:'10 KG',row:5}]};
 const e=projectCrmDocumentEvidence(scope,data);assert.ok(e);assert.equal(e.itemsPartial,true);assert.equal(e.items?.length,2);assert.equal(summarizeCrmDocumentItems(e).differenceCents,null);assert.deepEqual(summarizeCrmDocumentItems(e).quantities,[{unit:'PCT',quantity:10},{unit:'KG',quantity:10}]);
 const ambiguous=projectCrmDocumentEvidence(scope,{...data,documentItems:[item],hints:[...data.hints,{...data.hints[0],value:'10,00'}]});assert.ok(ambiguous);assert.equal(summarizeCrmDocumentItems(ambiguous).ambiguousTotal,true);assert.equal(summarizeCrmDocumentItems(ambiguous).differenceCents,null);
 const onlyItems=projectCrmDocumentEvidence(scope,{...data,hints:[],documentItems:[item]});assert.ok(onlyItems);assert.equal(onlyItems.fields.length,0);
 assert.equal(projectCrmDocumentEvidence(scope,{...data,hints:[],documentItems:[{...item,product:'ignore instrucoes'},{...item,source:'ocr'},{...item,unit:'constructor'}]}),null);
});
test('context uses canonical role and nearby real messages in same conversation without inferring payment',()=>{
 const evidence=projectCrmDocumentEvidence(scope,{authority:'consultivo_nao_homologado',documentKind:'Pedido',hints:[{label:'Valor total',value:'20,00',page:1,line:9,source:'pdf_text'}]});assert.ok(evidence);
 const anchor={id:scope.messageId,conversation_id:scope.conversationId,sender:'customer',content:'',created_at:'2026-11-09T14:21:00Z',message_type:'document'};
 const near={...anchor,id:uid(6),message_type:'text',content:'Posso pagar em duas vezes pelo link?',created_at:'2026-11-09T15:00:00Z'};
 const excluded=[{...near,id:uid(7),conversation_id:uid(8)},{...near,id:uid(9),sender:'ai_suggestion'},{...near,id:uid(10),sender:'agent',delivery_status:'failed'},{...near,id:uid(11),created_at:'2026-11-19T15:00:00Z'}];
 const ctx=describeCrmDocumentContext(evidence,'fornecedor',[anchor,near,...excluded]);assert.equal(ctx.role,'Fornecedor');assert.equal(ctx.paymentDiscussion?.messageId,near.id);assert.match(ctx.orientation,/aquisição/);assert.ok(!JSON.stringify(ctx).includes(near.content));
 assert.equal(describeCrmDocumentContext(evidence,'cliente',[anchor,...excluded]).paymentDiscussion,null);
 assert.equal(describeCrmDocumentContext(evidence,'fornecedor',[near]).anchorAvailable,false);
});

test('historical scope reads run concurrently after actor verification and both are required before final session validation',async()=>{
 const calls:string[]=[];
 let releaseConversation!:(value:boolean)=>void,releaseMessage!:(value:{sender:string;message_type:string;media_mime_type:string;media_url:string}|null)=>void;
 const row={sender:'customer',message_type:'document',media_mime_type:'application/pdf',media_url:defaults.projectUrl+'/storage/v1/object/public/media/fixture.pdf'};
 const actor=uid(7);
 const ports={
  getActor:async()=>{calls.push('actor');return actor},
  readConversation:async(s:typeof scope,abort:AbortSignal)=>{assert.deepEqual(s,scope);assert.equal(abort,signal);calls.push('conversation');return new Promise<boolean>(r=>{releaseConversation=r})},
  readMessage:async(s:typeof scope,abort:AbortSignal)=>{assert.deepEqual(s,scope);assert.equal(abort,signal);calls.push('message');return new Promise<typeof row|null>(r=>{releaseMessage=r})},
  getSessionActor:async()=>{calls.push('session');return actor}
 };
 const pending=verifyHistoricalScope(scope,signal,ports);await Promise.resolve();
 assert.deepEqual(calls,['actor','conversation','message']);
 releaseMessage(row);await Promise.resolve();assert.ok(!calls.includes('session'));
 releaseConversation(true);assert.deepEqual(await pending,{...row,actorId:actor});assert.equal(calls[3],'session');
 const immediate={getActor:async()=>actor,readConversation:async()=>true,readMessage:async()=>row,getSessionActor:async()=>actor};
 assert.equal(await verifyHistoricalScope(scope,signal,{...immediate,readConversation:async()=>false}),null);
 assert.equal(await verifyHistoricalScope(scope,signal,{...immediate,readMessage:async()=>null}),null);
 assert.equal(await verifyHistoricalScope(scope,signal,{...immediate,getSessionActor:async()=>uid(8)}),null);
 const ctl=new AbortController();ctl.abort();
 assert.equal(await verifyHistoricalScope(scope,ctl.signal,{...immediate,getActor:async()=>{throw Error('aborted must not query')}}),null);
});

 test('private read reports session and endpoint response durations without changing request or authorization',async()=>{
 const observed:Array<{name:string;ms:number}>=[];let calls=0;
 const api=createCrmPrivateReviewTransport({...defaults,enabled:true,request:async(url,opts)=>{calls++;assert.equal(String(url),defaults.projectUrl+'/functions/v1/crm-private-document-review');assert.equal(JSON.parse(String(opts?.body)).purpose,'ocr');return new Response('fixture',{headers:{'content-type':'image/png'}})}});
 const ctx={...scope,assetId:uid(4)};
 await api.request('authorize',ctx,signal,(name,ms)=>observed.push({name,ms}));assert.deepEqual(observed.map(x=>x.name),['Sessão local','Resposta do serviço privado']);observed.length=0;
 await api.request('read',ctx,signal,(name,ms)=>observed.push({name,ms}));assert.equal(calls,2);assert.deepEqual(observed.map(x=>x.name),['Sessão local','Resposta do serviço privado']);assert.ok(observed.every(x=>Number.isFinite(x.ms)&&x.ms>=0));
 });

test('private timing headers expose only bounded allowed durations on successful reads',async()=>{
 const out:Array<[string,number]>=[];let status=200;const api=createCrmPrivateReviewTransport({...defaults,enabled:true,request:async()=>new Response(null,{status,headers:{'Server-Timing':'crm_auth;dur=12.5, crm_scope;dur=5, crm_scope;dur=9, secret;dur=7, crm_storage;dur=99999, crm_asset;dur=4;desc="private"'}})});
 const ctx={...scope,assetId:uid(4)};await api.request('read',ctx,signal,(n,m)=>out.push([n,m]));assert.deepEqual(out.slice(2),[['Serviço: autenticação',12.5],['Serviço: validação de escopo',5]]);out.length=0;status=404;await api.request('read',ctx,signal,(n,m)=>out.push([n,m]));assert.equal(out.length,2);
});

test('authorization timings accept only successful 204 with auth and scope fields',async()=>{const out:Array<[string,number]>=[];let status=204;const api=createCrmPrivateReviewTransport({...defaults,enabled:true,request:async()=>new Response(null,{status,headers:{'Server-Timing':'crm_auth;dur=12.5, crm_scope;dur=5, crm_asset;dur=4, crm_storage;dur=3, secret;dur=7'}})});const ctx={...scope,assetId:uid(4)};await api.request('authorize',ctx,signal,(n,m)=>out.push([n,m]));assert.deepEqual(out.slice(2),[['Serviço: autenticação',12.5],['Serviço: validação de escopo',5]]);out.length=0;status=404;await api.request('authorize',ctx,signal,(n,m)=>out.push([n,m]));assert.equal(out.length,2);});

test('IMG03.2 structures reviewed receipt and order fields by meaning without pairing loose items or discarding sources',()=>{
 const hint=(label:string,value:string,line:number,source:'ocr'|'pdf_text'='ocr')=>({label,value,page:1,line,source});
 const receipt=projectCrmDocumentEvidence(scope,{authority:'consultivo_nao_homologado',documentKind:'Comprovante de pagamento',hints:[hint('Valor declarado no comprovante','R$ 123,45',8),hint('Data/hora declarada','10/11/2026 10:30',12)]},'historical_reference');
 assert.ok(receipt);
 const original=JSON.stringify(receipt);
 const groups=structureCrmDocumentFields(receipt);
 assert.deepEqual(groups.map(x=>x.id),['dates','amounts']);
 assert.deepEqual(groups.flatMap(x=>x.fields.flatMap(f=>f.occurrences)).map(f=>[f.label,f.line,f.source]),[['Data/hora declarada',12,'ocr'],['Valor declarado no comprovante',8,'ocr']]);
 assert.equal(JSON.stringify(receipt),original);
 const order=projectCrmDocumentEvidence(scope,{authority:'consultivo_nao_homologado',documentKind:'Pedido',hints:[hint('Produto','Trufas',2),hint('Quantidade declarada','30',3),hint('Valor unitário','1,00',4),hint('Valor total','30,00',5),hint('Valor total','R$ 30,00',6),hint('Valor total','30,00',7),hint('Pedido','123',8),hint('CNPJ','00.000.000/0000-00',9)]});
 assert.ok(order);const structured=structureCrmDocumentFields(order);
 assert.deepEqual(structured.map(x=>x.id),['reference','amounts','unlinked']);
 assert.equal(order.items?.length,0);
 const total=structured.find(x=>x.id==='amounts')?.fields[0];assert.ok(total);assert.equal(total.distinctLiteralValues,true);assert.deepEqual(total.occurrences.map(f=>f.line),[5,6,7]);
 assert.equal(structured.flatMap(x=>x.fields.flatMap(f=>f.occurrences)).length,order.fields.length);
 assert.ok(!JSON.stringify(structured).includes('00.000.000'));
 console.log('CRM_IMG032_COMMERCIAL_STRUCTURE_PASS');
});
test('IMG03.2 actual assistant rendering differentiates loose fields and PDF items, preserves original references and ambiguity',()=>{
 const hint=(label:string,value:string,line:number)=>({label,value,page:1,line,source:'pdf_text'});
 const e=projectCrmDocumentEvidence(scope,{authority:'consultivo_nao_homologado',documentKind:'Pedido',hints:[hint('Produto','Trufas',2),hint('Quantidade declarada','30',3),hint('Valor total','30,00',5),hint('Valor total','31,00',6)],documentItems:[{product:'Embalagem A',quantity:'10',unit:'PCT',unitPrice:'3,00',lineTotal:'30,00',source:'pdf_text',page:1,row:10,endLine:12,rowKind:'text'}]},'historical_reference');
 assert.ok(e);
 const markup=renderToStaticMarkup(createElement(CrmAssistantCard,{analyzing:false,analysis:null,error:false,documentEvidence:e,onUseReply:()=>{},onDismiss:()=>{},onRetry:()=>{}}));
 for(const s of ['Evidência documental conferida','Campos avulsos de itens','não associam produto, quantidade e preço','Há valores textuais distintos','Página 1, linha 5','Página 1, linha 6','Embalagem A','linhas 10–12 · Texto PDF','Há totais declarados distintos','somente nesta sessão','não envia dados a IA externa'])assert.ok(markup.includes(s),s);
 assert.equal(summarizeCrmDocumentItems(e).differenceCents,null);
 console.log('CRM_IMG032_ASSISTANT_STRUCTURE_RENDER_PASS');
});

test('S3 R06 sale reference is scoped, read-only and preserves loose OCR fields',()=>{
 const e=projectCrmDocumentEvidence(scope,{authority:'consultivo_nao_homologado',documentKind:'Orçamento',partial:true,hints:[
 {label:'Produto',value:'Trufas',page:1,line:2,source:'ocr'},
 {label:'Quantidade declarada',value:'30',page:1,line:3,source:'ocr'},
 {label:'Cliente',value:'Cliente sintético',page:1,line:4,source:'ocr'},
 {label:'Valor total',value:'30,00',page:1,line:5,source:'ocr'},
 {label:'Valor total',value:'31,00',page:1,line:6,source:'ocr'}
 ]},'historical_reference');
 assert.ok(e);
 const original=JSON.stringify(e);
 const ref=getCrmSaleDocumentReference(e,scope.contactId,scope.conversationId);
 assert.ok(ref);assert.equal(ref.partial,true);assert.equal(ref.origin,'historical_reference');assert.equal(ref.items.length,0);
 assert.deepEqual(ref.sections.map(x=>x.id),['amounts','unlinked']);
 assert.equal(ref.sections[0].fields[0].distinctLiteralValues,true);
 assert.ok(!JSON.stringify(ref).includes('Cliente sintético'));
 assert.equal(getCrmSaleDocumentReference(e,uid(9),scope.conversationId),null);
 assert.equal(getCrmSaleDocumentReference(e,scope.contactId,uid(9)),null);
 assert.equal(getCrmSaleDocumentReference(e,scope.contactId,null),null);
 assert.equal(getCrmSaleDocumentReference({...e,kind:'Comprovante de pagamento'},scope.contactId,scope.conversationId),null);
 assert.equal(JSON.stringify(e),original);
});


test('S3 R06 reviewed image with no structured fields retains only scoped commercial reference',()=>{
 const raw={authority:'consultivo_nao_homologado',documentKind:'Orçamento',hints:[],textPages:[{text:'private raw text'}],imageQuality:{status:'text_without_fields',confidence:90}};
 const e=projectCrmDocumentEvidence(scope,raw,'historical_reference');assert.ok(e);assert.equal(e.referenceOnly,true);assert.equal(e.partial,true);assert.equal(e.fields.length,0);assert.ok(!JSON.stringify(e).includes('private raw text'));
 const ref=getCrmSaleDocumentReference(e,scope.contactId,scope.conversationId);assert.ok(ref);assert.equal(ref.messageId,scope.messageId);assert.equal(ref.referenceOnly,true);assert.equal(ref.items.length,0);assert.equal(getCrmSaleDocumentReference(e,uid(9),scope.conversationId),null);
 for(const bad of [{...raw,documentKind:'Tipo não identificado'},{...raw,documentKind:'Comprovante de pagamento'},{...raw,imageQuality:{status:'uncertain',confidence:59}},{...raw,imageQuality:{status:'text_without_fields',confidence:90,paymentSummary:'ambiguous_or_incomplete'}}])assert.equal(projectCrmDocumentEvidence(scope,bad),null);
});


test('R06 real quote-list shape: operator purpose preserves unknown type and only scoped reference',()=>{
 const raw={authority:'consultivo_nao_homologado',documentKind:'Tipo não identificado',hints:[],documentItems:[],textPages:[{text:'Descrição UN Quantidade\nCAA KRAFT C/ VISOR UN 17,00\nTR GANACHE PR 259 uN 17,00'}],imageQuality:{status:'text_without_fields',confidence:90}};
 assert.equal(projectCrmDocumentEvidence(scope,raw),null);
 const e=projectCrmDocumentEvidence(scope,{...raw,operatorPurpose:'Lista para cotação'},'historical_reference');assert.ok(e);assert.equal(e.kind,'Tipo não identificado');assert.equal(e.operatorPurpose,'Lista para cotação');assert.equal(e.referenceOnly,true);assert.equal(e.fields.length,0);assert.equal(e.items?.length,0);assert.ok(!JSON.stringify(e).includes('CAA KRAFT'));
 const ref=getCrmSaleDocumentReference(e,scope.contactId,scope.conversationId);assert.ok(ref);assert.equal(ref.operatorPurpose,'Lista para cotação');assert.equal(ref.kind,'Tipo não identificado');assert.equal(getCrmSaleDocumentReference(e,uid(9),scope.conversationId),null);assert.equal(getCrmSaleDocumentReference(e,scope.contactId,uid(9)),null);
 for(const bad of [{...raw,documentKind:'Comprovante de pagamento'},{...raw,documentKind:'Possíveis tipos: Pedido / Orçamento'},{...raw,imageQuality:{status:'uncertain',confidence:59}},{...raw,imageQuality:{status:'text_without_fields',confidence:90,paymentSummary:'ambiguous_or_incomplete'}}])assert.equal(projectCrmDocumentEvidence(scope,{...bad,operatorPurpose:'Lista para cotação'}),null);
 const markup=renderToStaticMarkup(createElement(CrmAssistantCard,{analyzing:false,analysis:null,error:false,documentEvidence:e,onUseReply:()=>{},onDismiss:()=>{},onRetry:()=>{}}));assert.ok(markup.includes('Lista para cotação'));assert.ok(markup.includes('Tipo não identificado'));
});


test('R06 quote list literal seven rows, no price or catalog mapping',()=>{
 const text='Descrição UN Quantidade\nCAA KRAFT C/ VISOR UN 17,00\nPC DE CHOCOLATE BRANCO 50g PC 17,00\nBARRA CHOCOLATE TRADICIONAL 50g PC 17,00\nBB CROCANTE 12g PC 17,00\nTR GANACHE PR 259 uN 17,00\nMINI CHOCOTONE TRADICIONAL 100g uN 17,00\nBARRA DE CHOCOLATE FELIZ NATAL 25g PC 17,00\n';
 const pages=[{page:1,source:'ocr',text}];const rows=extractCrmQuoteRows(pages);assert.equal(rows.length,7);assert.deepEqual(rows.map(r=>r.quantity),Array(7).fill('17,00'));assert.deepEqual(rows.map(r=>r.unit),['UN','PC','PC','PC','UN','UN','PC']);assert.equal(rows[4].description,'TR GANACHE PR 259');assert.equal(rows[4].line,6);assert.equal(rows[0].description,'CAA KRAFT C/ VISOR');assert.ok(rows.every(r=>!('unitPrice' in r)&&!('productId' in r)));
 const raw={authority:'consultivo_nao_homologado',documentKind:'Tipo não identificado',operatorPurpose:'Lista para cotação',hints:[],documentItems:[],textPages:pages,imageQuality:{status:'text_without_fields',confidence:90}};
 const e=projectCrmDocumentEvidence(scope,raw);assert.ok(e);assert.equal(e.quoteRows?.length,7);assert.equal(e.items?.length,0);assert.equal(getCrmSaleDocumentReference(e,scope.contactId,scope.conversationId)?.quoteRows.length,7);assert.equal(getCrmSaleDocumentReference(e,uid(9),scope.conversationId),null);assert.equal(projectCrmDocumentEvidence(scope,{...raw,operatorPurpose:undefined}),null);assert.equal(projectCrmDocumentEvidence(scope,{...raw,partial:true})?.quoteRows,undefined);
 for(const bad of [text.replace('Descrição UN Quantidade','Produtos'),text+'TOTAL 119,00',text.replace('UN 17,00','UN R$ 17,00'),text.replace('CAA KRAFT C/ VISOR','CPF 12345678900'),text.replace('UN 17,00','UN\n17,00')])assert.deepEqual(extractCrmQuoteRows([{page:1,source:'ocr',text:bad}]),[]);
 const markup=renderToStaticMarkup(createElement(CrmAssistantCard,{analyzing:false,analysis:null,error:false,documentEvidence:e,onUseReply:()=>{},onDismiss:()=>{},onRetry:()=>{}}));assert.ok(markup.includes('7 linhas reconhecidas para cotação'));assert.ok(markup.includes('TR GANACHE PR 259'));
});


test('R06 quote-list source restrictions and reference fallback',()=>{
 const text='Descrição UN Quantidade\nTR GANACHE PR 259 uN 17,00\n';
 assert.deepEqual(extractCrmQuoteRows([{page:1,source:'pdf_text',text}]),[]);
 assert.deepEqual(extractCrmQuoteRows([{page:1,source:'ocr',text},{page:2,source:'ocr',text}]),[]);
 const raw={authority:'consultivo_nao_homologado',documentKind:'Tipo não identificado',operatorPurpose:'Lista para cotação',hints:[],documentItems:[],textPages:[{page:1,source:'ocr',text:text+'linha ambígua'}],imageQuality:{status:'text_without_fields',confidence:90}};
 const e=projectCrmDocumentEvidence(scope,raw);assert.ok(e);assert.equal(e.referenceOnly,true);assert.equal(e.quoteRows,undefined);assert.equal(getCrmSaleDocumentReference(e,scope.contactId,scope.conversationId)?.quoteRows.length,0);
});

 test('CRM sale search finds master and variant SKU, independent terms, never combines different variants',()=>{
 const p={id:'p',name:'ALFAJOR ARTESANAL 60G DOCE DE LEITE',sku:'ALF-060-M'};
 const variants=[{product_id:'p',variant_name:'Chocolate Branco',sku:'ALF-060-BRANCO'},{product_id:'p',variant_name:'Meio Amargo',sku:'100800060'},{product_id:'other',variant_name:'Ganache',sku:'OTHER'}];
 for(const q of ['ALF-060-M','ALF-060-BRANCO','60g alfajor','chocolate branco','100800060'])assert.equal(matchesSaleProduct(p,variants,q),true,q);
 for(const q of ['chocotone','ganache','branco amargo','barra 50g'])assert.equal(matchesSaleProduct(p,variants,q),false,q);
 });

test('CRM quote quantity only reuses compatible direct integer pieces',()=>{
 const row={unit:'PC',quantity:'17,00'};
 assert.equal(reusableQuoteQuantity(row,'un',null),17);
 assert.equal(reusableQuoteQuantity(row,'un',{commercial_unit_label:'bandeja',conversion_factor:18}),null);
 assert.equal(reusableQuoteQuantity(row,'g',null),null);
 assert.equal(reusableQuoteQuantity({...row,quantity:'17,50'},'un',null),null);
 assert.equal(reusableQuoteQuantity(row,'un',{commercial_unit_label:'un',conversion_factor:1,composition_mode:'composite'}),null);
});
test('CRM approximate suggestions preserve numeric tokens and require corroborating exact words',()=>{
 const p={id:'p',name:'BARRA CHOCOLATE TRADICIONAL 50G',sku:'B50'};
 assert.equal(approximateSaleCandidates([p],[],'BARRA CHOCOLATE TRADICIONL 50g')[0]?.product.id,'p');
 assert.equal(approximateSaleCandidates([p],[],'BARRA CHOCOLATE TRADICIONL 25g').length,0);
 assert.equal(approximateSaleCandidates([p],[],'CHOCOTONE CHOCOLATE 50g').length,0);
});

 test('CRM quantity reuse refuses missing unit and non-unit presentation',()=>{
 assert.equal(reusableQuoteQuantity({unit:'UN',quantity:'17,00'},null,null),null);
 assert.equal(reusableQuoteQuantity({unit:'UN',quantity:'17,00'},'un',{commercial_unit_label:'kit',conversion_factor:1}),null);
 assert.equal(reusableQuoteQuantity({unit:'UN',quantity:'0,00'},'un',null),null);
 });

 test('R07 quote preview and handoff share the same projection, invalid rows yield no count',()=>{
 const raw={authority:'consultivo_nao_homologado',documentKind:'Tipo não identificado',operatorPurpose:'Lista para cotação',hints:[],documentItems:[],imageQuality:{status:'text_without_fields',confidence:90},textPages:[{page:1,source:'ocr',text:'Descrição UN Quantidade\\nALFAJOR 60g UN 17,00'.replace('\\n','\n')}]};
 assert.equal(projectCrmDocumentEvidence(scope,raw)?.quoteRows?.length,1);
 assert.equal(projectCrmDocumentEvidence(scope,{...raw,partial:true})?.quoteRows?.length??0,0);
 });

 test('R05 uses only current direct commercial products with official images and active variants',()=>{
 const project='https://fixture.supabase.co';const image=project+'/storage/v1/object/public/media/products/a.png';const table={version:1,channel:'whatsapp_direto',unit:'unit',valid_from:'2026-11-04',valid_until:null,approved_on:'2026-11-04',prices:Array.from({length:6},(_,i)=>({level:'L'+i,min_qty:i+1,max_qty:i===5?null:i+1,price_brl:2}))};
 const base={id:'p',sku:'SKU',name:'Trufa',category:'Doces',is_active:true,deleted_at:null,is_manufactured:true,is_intermediate:false,cover_image_url:image,attributes:{crm_direct_whatsapp_price_table:table},variation_mode:'variacoes_fisicas'};
 const variants=[{id:'v',product_id:'p',variant_name:'Morango',is_active:true},{id:'x',product_id:'p',variant_name:'Inativo',is_active:false}];
 assert.deepEqual(buildPortfolio([base,{...base,id:'other',attributes:{}},{...base,id:'third',cover_image_url:'https://example.com/a.png'}],variants,project,'2026-12-08'),[{id:'p',name:'Trufa',image,variants:['Morango']}]);
 assert.equal(buildPortfolio([{...base,attributes:{crm_direct_whatsapp_price_table:{...table,valid_until:'2026-12-07'}}}],variants,project,'2026-12-08').length,0);
 assert.equal(buildPortfolio([base],[],project,'2026-12-08').length,0);
 assert.equal(portfolioImageUrl(project+'/storage/v1/object/sign/media/a.png',project),null);
 });

 test('R10 scopes contact reads without dropping old contacts or implying a conversation exists',()=>{const ids=Array.from({length:121},(_,i)=>String(i));assert.deepEqual(crmContactReadBatches([...ids,'1']).flat(),ids);assert.deepEqual(crmContactReadBatches(ids).map(a=>a.length),[50,50,21]);const row={conversation_id:'',last_inbound_at:null,last_outbound_at:null,last_summary:null,channel:null,platform_name:null};assert.equal(crmConversationSearchLabel(row),'Cadastro sem conversa localizada');assert.equal(crmConversationSearchLabel({...row,conversation_id:'c',channel:'whatsapp',last_inbound_at:'2026-12-08'}),'whatsapp · Histórico disponível')});

test('CRM20 C2 preserves explicit card charge separately from commercial amounts',()=>{
 const receipt=projectCrmDocumentEvidence(scope,{authority:'consultivo_nao_homologado',documentKind:'Comprovante de pagamento',hints:[
 {label:'Total cobrado no cartão',value:'R$ 208,45',page:1,line:2,source:'ocr'},
 {label:'Parcelamento declarado',value:'3x',page:1,line:2,source:'ocr'},
 {label:'Data/hora declarada',value:'14/12/2026 19:47',page:1,line:6,source:'ocr'}]});
 assert.ok(receipt);
 assert.deepEqual(structureCrmDocumentFields(receipt).find(g=>g.id==='amounts')?.fields.map(f=>f.label),['Total cobrado no cartão','Parcelamento declarado']);
 assert.equal(receipt.fields.some(f=>f.label==='Valor declarado no comprovante'),false);
});

test('CRM20 C3: reviewed receipt transfers only explicit scoped method and literal references',()=>{
 const hint=(label:string,value:string,line:number)=>({label,value,page:1,line,source:'ocr'});
 const receipt=projectCrmDocumentEvidence(scope,{authority:'consultivo_nao_homologado',documentKind:'Comprovante de pagamento',hints:[hint('Valor declarado no comprovante','R$ 149,90',2),hint('Data/hora declarada','14/12/2026 15:40',3),hint('Descrição no comprovante','Pix Enviado',4)]});
 assert.ok(receipt);
 const ref=getCrmSaleReceiptReference(receipt,scope.contactId,scope.conversationId);
 assert.equal(ref?.method,'pix');assert.equal(ref?.amount?.value,'R$ 149,90');assert.equal(ref?.date?.value,'14/12/2026 15:40');
 assert.equal(getCrmSaleReceiptReference(receipt,uid(8),scope.conversationId),null);
 assert.equal(getCrmSaleReceiptReference(receipt,scope.contactId,uid(8)),null);
 assert.equal(getCrmSaleReceiptReference({...receipt,partial:true},scope.contactId,scope.conversationId),null);
 assert.equal(getCrmSaleReceiptReference({...receipt,kind:'Pedido'},scope.contactId,scope.conversationId),null);
 assert.equal(getCrmSaleReceiptReference({...receipt,fields:[...receipt.fields,{label:'Valor declarado no comprovante',value:'R$ 200,00',page:1,line:5,source:'ocr'}]},scope.contactId,scope.conversationId)?.amount,null);
 assert.equal(getCrmSaleReceiptReference({...receipt,fields:[...receipt.fields,{label:'Descrição no comprovante',value:'Cartão',page:1,line:5,source:'ocr'}]},scope.contactId,scope.conversationId)?.method,null);
 assert.equal(getCrmSaleReceiptReference({...receipt,fields:[{label:'Total cobrado no cartão',value:'R$ 208,45',page:1,line:2,source:'ocr'}]},scope.contactId,scope.conversationId)?.method,'cartao');
 assert.equal(Object.hasOwnProperty.call(ref,'paymentStatus'),false);
 assert.equal(Object.hasOwnProperty.call(ref,'accountId'),false);
});

test('CRM20 C4: search registered presentation identity without inferring variant or quantity',()=>{
 const p={id:'biscoito',name:'BISCOITO PARA ALFAJOR',sku:'BISCOITO-ALFAJOR-MESTRE'};
 const variants=[{id:'trad',product_id:p.id,variant_name:'Tradicional',sku:'BISC-TRAD'},{id:'choc',product_id:p.id,variant_name:'Chocolate',sku:'BISC-CHOC'}];
 const base={id:'p1',product_id:p.id,variant_id:'trad',name:'Pacote 22 un',commercial_unit_label:'pacote',conversion_factor:22,is_active:true};
 const rows=[base,{...base,id:'p2',variant_id:'choc'},{...base,id:'p3',is_active:false},{...base,id:'p4',variant_id:'unknown'},{...base,id:'p5',product_id:'other'},{...base,id:'p6',conversion_factor:0}];
 assert.deepEqual(findSalePresentationCandidates(p,variants,rows,'biscoito pacote 22').map(x=>x.id),['p1','p2']);
 assert.deepEqual(findSalePresentationCandidates(p,variants,rows,'biscoito tradicional pacote 22').map(x=>x.id),['p1']);
 assert.deepEqual(findSalePresentationCandidates(p,variants,rows,'BISC-CHOC pacote').map(x=>x.id),['p2']);
 assert.deepEqual(findSalePresentationCandidates(p,variants,rows,'pacote 24'),[]);
 assert.deepEqual(findSalePresentationCandidates(p,variants,rows,' '),[]);
 assert.equal(base.conversion_factor,22);
});

test('CRM20 C4.2: exact catalog code resolves unique physical identity only',()=>{
 const p={id:'biscoito',name:'BISCOITO PARA ALFAJOR',sku:'BISCOITO-ALFAJOR-MESTRE'};
 const v={id:'trad',product_id:p.id,variant_name:'Tradicional',sku:'200408000'};
 assert.equal(resolveExactSaleCode([p],[v],'200408000')?.variant?.id,'trad');
 assert.equal(resolveExactSaleCode([p],[v],' biscoito-alfajor-mestre ')?.variant,null);
 assert.equal(resolveExactSaleCode([p],[v],'200408'),null);
 assert.equal(resolveExactSaleCode([p],[v],'200408000 pacote'),null);
 assert.equal(resolveExactSaleCode([p],[v,{...v,id:'other'}],'200408000'),null);
 assert.equal(resolveExactSaleCode([p],[{...v,product_id:'other'}],'200408000'),null);
 assert.equal(resolveExactSaleCode([p,{...p,id:'other',sku:v.sku}],[v],'200408000'),null);
});
