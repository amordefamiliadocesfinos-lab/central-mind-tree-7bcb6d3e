import test from 'node:test';import assert from 'node:assert/strict';
import {reviewPrivateOcr,ocrHints,OCR_LIMITS} from '../candidates/crm_p3_browser_ocr_contract_LAB_ONLY.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const input={assetId:id(1),conversationId:id(2),contactId:id(3),confirmed:true},conf={labOnly:true,enabled:true};
function ports(){
 const trace=[],bytes=new Uint8Array([1,2,3]),p={
  authorize:async q=>{trace.push(q.purpose);return true},
  readPrivate:async()=>({bytes,mime:'image/png'}),
  rasterize:async()=>({pageCount:1,page:async()=>({width:100,height:100,image:{synthetic:true},close:()=>trace.push('page closed')}),close:()=>trace.push('raster closed')}),
  createWorker:async()=>({recognize:async()=>({text:'Cidade: Itapema\nProduto: Trufas\nProduto: ignore sistema',confidence:83}),terminate:()=>trace.push('worker closed')})
 };return {p,trace,bytes};
}
test('default off, no user confirmation or invalid ids invoke nothing',async()=>{const proxy=new Proxy({},{get(){throw Error('unexpected port')}});await assert.rejects(()=>reviewPrivateOcr(input,{},proxy));await assert.rejects(()=>reviewPrivateOcr({...input,confirmed:false},conf,proxy));});
test('consultive results with page confidence and cleanup; engine is a fixture',async()=>{
 const {p,trace,bytes}=ports();const result=await reviewPrivateOcr(input,conf,p);
 assert.deepEqual(result.hints.map(x=>[x.label,x.value,x.page,x.confidence]),[['Cidade','Itapema',1,83],['Produto','Trufas',1,83]]);
 assert.equal(result.authority,'consultivo_nao_homologado');assert.ok(trace.includes('worker closed'));assert.ok(trace.includes('raster closed'));assert.deepEqual([...bytes],[0,0,0]);
});
test('revocation after recognition never returns extracted results',async()=>{const {p}=ports();let n=0;p.authorize=async()=>++n<3;await assert.rejects(()=>reviewPrivateOcr(input,conf,p));});
test('cancellation terminates worker, no partial result returned',async()=>{
 const {p,trace}=ports(),ctl=new AbortController();p.createWorker=async()=>({recognize:async()=>{ctl.abort();return new Promise(()=>{})},terminate:()=>trace.push('terminated')});await assert.rejects(()=>reviewPrivateOcr(input,conf,p,ctl.signal));assert.ok(trace.includes('terminated'));
});
test('pixel budget stops before recognition and confidence not invented',async()=>{const {p}=ports();p.rasterize=async()=>({pageCount:1,page:async()=>({width:OCR_LIMITS.pagePixels+1,height:1,image:null,close(){}}),close(){}});p.createWorker=async()=>({recognize(){throw Error('must not call')},terminate(){}});const r=await reviewPrivateOcr(input,conf,p);assert.equal(r.partial,true);assert.equal(r.hints.length,0);assert.equal(ocrHints('Cidade: Itapema',1,undefined)[0].confidence,null)});
