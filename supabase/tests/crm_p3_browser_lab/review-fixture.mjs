import {mountDocumentReview} from './review-panel.mjs';
import {mountHistoricalDocumentReview} from './panel-entry.mjs';
import {createHistoricalDocumentTransport,verifyHistoricalScope} from './historical-test-transport.mjs';
import {projectCrmDocumentEvidence,structureCrmDocumentFields} from './historical-test-evidence.mjs';
import {scannedPdf,image} from './fixture.mjs';
let panel,token='',documentEvidence=null;
window.readDocumentEvidence=()=>documentEvidence;
window.readHistoricalCommercialStructure=()=>documentEvidence?.fields?structureCrmDocumentFields(documentEvidence):null;
window.syntheticPdf=async()=>Array.from(await scannedPdf());
window.syntheticImage=async(mime,variant)=>Array.from(await image(mime,variant));
window.openReview=(config,ctx,jwt)=>{panel?.destroy();token=jwt;panel=mountDocumentReview(document.getElementById('review'),config,ctx,()=>token,undefined,value=>{documentEvidence=value})};
window.switchReview=ctx=>panel.setContext(ctx);
window.closeReview=()=>{panel?.destroy();token=''};
window.reviewReady=true;

// Production transport, scope verifier, mount and projection with synthetic local
// authorization/read ports. No real legacy URL is fetched and no production DB is used.
let historicalAllowed=false,historicalReads=0,historicalVerifications=0;
window.historicalStats=()=>({reads:historicalReads,verifications:historicalVerifications});
window.revokeHistoricalReview=()=>{historicalAllowed=false};
window.openHistoricalReview=async(scope,actor,mime,allowed)=>{
 panel?.destroy();panel=null;documentEvidence=null;
 historicalAllowed=allowed;historicalReads=0;historicalVerifications=0;
 const bytes=await image(mime,'card_preamble');
 const projectUrl='https://synthetic.supabase.co';
 const url=projectUrl+'/storage/v1/object/public/media/fixture/'+scope.messageId;
 const same=s=>Object.keys(scope).every(k=>s[k]===scope[k]);
 const api=createHistoricalDocumentTransport({projectUrl,scope,verify:(s,signal)=>{
  historicalVerifications++;
  return verifyHistoricalScope(s,signal,{
   getActor:async()=>actor,
   readConversation:async q=>historicalAllowed&&same(q),
   readMessage:async q=>historicalAllowed&&same(q)?{sender:'customer',message_type:'image',media_url:url,media_mime_type:mime}:null,
   getSessionActor:async()=>actor
  });
 },request:async(input,init)=>{
  if(input!==url||!historicalAllowed||init.credentials!=='omit'||init.redirect!=='error'||init.cache!=='no-store'||init.referrerPolicy!=='no-referrer'||init.headers)throw Error('unexpected historical request');
  historicalReads++;return new Response(bytes.slice(),{headers:{'content-type':mime,'content-length':String(bytes.length)}});
 }});
 const ctx=await api.resolve(scope,new AbortController().signal);
 if(!ctx)return false;
 panel=mountHistoricalDocumentReview(document.getElementById('review'),ctx,api,result=>{documentEvidence=result===null?null:projectCrmDocumentEvidence(ctx,result,'historical_reference')},true);
 return true;
};
