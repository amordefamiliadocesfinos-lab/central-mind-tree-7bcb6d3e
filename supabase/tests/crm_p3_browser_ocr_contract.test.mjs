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

test('IMG02 image-only triage withholds low or unknown confidence including plausible financial text; raw text retained',async()=>{for(const confidence of [undefined,NaN,59.9]){const {p,trace,bytes}=ports();const raw='Pedido de venda 123\nValor total: R$ 850,00\nCidade: Itapema';p.createWorker=async()=>({recognize:async()=>({text:raw,confidence}),terminate:()=>trace.push('worker closed')});const r=await reviewPrivateOcr(input,conf,p);assert.equal(r.imageQuality.status,'uncertain');assert.equal(r.imageQuality.withheld,2);assert.equal(r.hints.length,0);assert.equal(r.documentKind,'Tipo não identificado');assert.equal(r.textPages[0].text,raw);assert.equal(trace.filter(x=>x==='ocr').length,3);assert.ok(trace.includes('worker closed'));assert.deepEqual([...bytes],[0,0,0])}});
test('IMG02 distinguishes empty OCR, unstructured text and consultive fields, without claiming document or photo identity',async()=>{for(const [raw,confidence,status] of [['...!?',95,'no_text'],['Olá, tudo bem?',92,'text_without_fields'],['Cidade: Itapema',60,'review_fields']]){const {p}=ports();p.createWorker=async()=>({recognize:async()=>({text:raw,confidence}),terminate(){}});const r=await reviewPrivateOcr(input,conf,p);assert.equal(r.imageQuality.status,status);assert.equal(r.imageQuality.width,100);assert.equal(r.imageQuality.height,100);assert.equal(r.imageQuality.sampledToneRange,null);assert.equal(r.hints.length,status==='review_fields'?1:0)}});
test('IMG02 does not change scanned or textual PDF contract',async()=>{const {p,bytes}=ports();p.readPrivate=async()=>({bytes,mime:'application/pdf'});p.createWorker=async()=>({recognize:async()=>({text:'Cidade: Itapema',confidence:20}),terminate(){}});const r=await reviewPrivateOcr(input,conf,p);assert.equal(r.imageQuality,undefined);assert.equal(r.hints.length,1);});

const paymentSummaryFixture='Resumo de pagamento\nValor do pagamento\nR$ 123,45\nData e hora\n03/12/2026 09:30:00';
async function summaryResult(raw,confidence=90,mime='image/png'){
 const {p,trace,bytes}=ports();p.readPrivate=async()=>({bytes,mime});p.createWorker=async()=>({recognize:async()=>({text:raw,confidence}),terminate:()=>trace.push('worker closed')});
 const result=await reviewPrivateOcr(input,conf,p);assert.equal(trace.filter(x=>x==='ocr').length,3);assert.deepEqual([...bytes],[0,0,0]);return result;
}
test('IMG03.1 synthetic payment summary with split labels produces only literal, traceable consultive fields',async()=>{
 const r=await summaryResult(paymentSummaryFixture);
 assert.equal(r.documentKind,'Comprovante de pagamento');assert.equal(r.imageQuality.status,'review_fields');assert.equal(r.imageQuality.paymentSummary,'review');assert.equal(r.authority,'consultivo_nao_homologado');
 assert.deepEqual(r.hints.map(h=>[h.label,h.value,h.page,h.line,h.source,h.confidence]),[['Valor declarado no comprovante','R$ 123,45',1,3,'ocr',90],['Data/hora declarada','03/12/2026 09:30:00',1,5,'ocr',90]]);
 assert.equal(r.textPages[0].text,paymentSummaryFixture);
 const inline=await summaryResult('Resumo do pagamento\nValor: R$ 1.234,56\nData/hora: 29/02/2024 23:59\nConta: 123456789');assert.deepEqual(inline.hints.map(h=>[h.value,h.line]),[['R$ 1.234,56',2],['29/02/2024 23:59',3]]);
 console.log('CRM_IMG031_PAYMENT_SUMMARY_LITERAL_FIELDS_PASS');
});
test('IMG03.1 blocks duplicate, conflicting, missing or invalid labeled fields without generic fallback',async()=>{
 for(const raw of [paymentSummaryFixture+'\nValor: R$ 321,00',paymentSummaryFixture+'\nData: 04/12/2026',paymentSummaryFixture+'\nTotal: R$ 123,45',paymentSummaryFixture+'\nResumo de pagamento',paymentSummaryFixture.replace('03/12/2026','31/02/2026'),paymentSummaryFixture.replace('09:30:00','29:30:00'),paymentSummaryFixture.replace('R$ 123,45','123,45'),paymentSummaryFixture.replace('Data e hora\n',''), 'Resumo de pagamento\nValor: R$ 123,45\nCidade: Itapema']){
  const r=await summaryResult(raw);assert.equal(r.hints.length,0,raw);assert.equal(r.documentKind,'Tipo não identificado');assert.equal(r.imageQuality.paymentSummary,'ambiguous_or_incomplete');assert.equal(r.textPages[0].text,raw);
 }
 const unrelated=await summaryResult('Conversa informal\nR$ 123,45\n03/12/2026 09:30:00');assert.equal(unrelated.hints.length,0);assert.equal(unrelated.documentKind,'Tipo não identificado');
 console.log('CRM_IMG031_AMBIGUITY_GUARD_PASS');
});
test('IMG03.1 low confidence still suppresses fields, PDF summary behavior unchanged',async()=>{
 const low=await summaryResult(paymentSummaryFixture,44);assert.equal(low.hints.length,0);assert.equal(low.documentKind,'Tipo não identificado');assert.equal(low.imageQuality.status,'uncertain');
 const pdf=await summaryResult(paymentSummaryFixture,90,'application/pdf');assert.equal(pdf.hints.length,0);assert.equal(pdf.documentKind,'Tipo não identificado');assert.equal(pdf.imageQuality,undefined);
});

const observedCardFixture='Resumo do pagamento\nPagamento 1x R$ 123,45 (R$ 123,45)\nTitular do cartão [omitido]\nCartão [omitido]\nID de cobrança [omitido]\nData de pagamento 10/11/2026 10:30';
test('IMG03.1 residual observed card layout: one installment, matching total and literal date with physical lines',async()=>{
 for(const mime of ['image/png','image/jpeg']){
  const r=await summaryResult(observedCardFixture,90,mime);
  assert.equal(r.documentKind,'Comprovante de pagamento');assert.equal(r.authority,'consultivo_nao_homologado');assert.equal(r.imageQuality.status,'review_fields');
  assert.deepEqual(r.hints.map(h=>[h.label,h.value,h.page,h.line,h.source]),[['Valor declarado no comprovante','R$ 123,45',1,2,'ocr'],['Data/hora declarada','10/11/2026 10:30',1,6,'ocr']]);
  for(const h of r.hints)assert.ok(r.textPages[0].text.split(/\r?\n/)[h.line-1].includes(h.value));
  assert.equal(r.textPages[0].text,observedCardFixture);
 }
 console.log('CRM_IMG031_OBSERVED_CARD_LAYOUT_PASS');
});
test('IMG03.1 residual rejects conflicts, malformed amounts, multiple installments, duplicate dates and bypass',async()=>{
 for(const raw of [observedCardFixture.replace('(R$ 123,45)','(R$ 124,45)'),observedCardFixture.replace('1x','2x'),observedCardFixture.replace(' (R$ 123,45)',''),observedCardFixture.replace('10/11/2026','31/11/2026'),observedCardFixture.replace('10:30','25:30'),observedCardFixture.replace(' 10:30',''),observedCardFixture+'\nValor: R$ 123,45',observedCardFixture+'\nData: 10/11/2026',observedCardFixture+'\nPagamento 1x R$ 123,45 (R$ 123,45)',observedCardFixture+'\nData de pagamento 10/11/2026 10:30',paymentSummaryFixture+'\nPagamento 2x R$ 123,45 (R$ 246,90)',paymentSummaryFixture+'\nData de pagamento inválida',observedCardFixture+'\nData de pagamento: 11/11/2026 10:30']){
  const r=await summaryResult(raw);assert.equal(r.hints.length,0,raw);assert.equal(r.documentKind,'Tipo não identificado');assert.equal(r.imageQuality.paymentSummary,'ambiguous_or_incomplete');assert.equal(r.textPages[0].text,raw);
 }
 const low=await summaryResult(observedCardFixture,44);assert.equal(low.hints.length,0);assert.equal(low.documentKind,'Tipo não identificado');
 const pdf=await summaryResult(observedCardFixture,90,'application/pdf');assert.equal(pdf.hints.length,0);assert.equal(pdf.imageQuality,undefined);
 console.log('CRM_IMG031_OBSERVED_CARD_GUARDS_PASS');
});

const cardPreamble=['Loja Exemplo','Compra realizada','Pedido de teste','Canal digital','Cartao de credito','Detalhes da compra'];
const prefixedCard=cardPreamble.join('\n')+'\n'+observedCardFixture;
test('IMG03.1 DG04 reproduces six preamble lines and retains physical origins, including empty lines',async()=>{
 for(const mime of ['image/png','image/jpeg'])for(const n of [0,3,4,6]){
  const raw=[...cardPreamble.slice(0,n),observedCardFixture].join('\n');
  const r=await summaryResult(raw,90,mime);
  assert.equal(r.documentKind,'Comprovante de pagamento');
  assert.equal(r.imageQuality.status,'review_fields');assert.equal(r.authority,'consultivo_nao_homologado');
  assert.deepEqual(r.hints.map(h=>[h.label,h.value,h.page,h.line,h.source]),[['Valor declarado no comprovante','R$ 123,45',1,n+2,'ocr'],['Data/hora declarada','10/11/2026 10:30',1,n+6,'ocr']]);
  assert.equal(r.textPages[0].text,raw);
 }
 const blanks=await summaryResult(cardPreamble.join('\n\n')+'\n\n'+observedCardFixture);
 assert.deepEqual(blanks.hints.map(h=>h.line),[14,18]);
 console.log('CRM_IMG031_PREAMBLE_LITERAL_FIELDS_PASS');
});
test('IMG03.1 DG04 preserves bounded scope, unique title, candidates, order, confidence and PDF isolation',async()=>{
 for(const raw of [prefixedCard+'\nResumo do pagamento',prefixedCard.replace('(R$ 123,45)','(R$ 124,45)'),prefixedCard.replace('1x','2x'),prefixedCard.replace('10/11/2026','31/11/2026'),prefixedCard+'\nData: 10/11/2026',prefixedCard+'\nTotal: R$ 123,45',prefixedCard.replace('Loja Exemplo','Valor: R$ 123,45'),prefixedCard.replace('\nData de pagamento 10/11/2026 10:30','').replace('Loja Exemplo','Data de pagamento 10/11/2026 10:30'),cardPreamble.join('\n')+'\n'+paymentSummaryFixture,cardPreamble.join('\n')+'\nResumo do pagamento\nData de pagamento 10/11/2026 10:30\nPagamento 1x R$ 123,45 (R$ 123,45)']){
  const r=await summaryResult(raw);assert.equal(r.hints.length,0,raw);assert.equal(r.documentKind,'Tipo não identificado');assert.equal(r.imageQuality.paymentSummary,'ambiguous_or_incomplete');
 }
 const outside=await summaryResult('Linha adicional\n'+prefixedCard);assert.equal(outside.hints.length,0);assert.equal(outside.documentKind,'Tipo não identificado');
 const low=await summaryResult(prefixedCard,44);assert.equal(low.hints.length,0);assert.equal(low.documentKind,'Tipo não identificado');
 const pdf=await summaryResult(prefixedCard,90,'application/pdf');assert.equal(pdf.hints.length,0);assert.equal(pdf.imageQuality,undefined);
 console.log('CRM_IMG031_PREAMBLE_GUARDS_PASS');
});

test('IMG03.2 image loose product and quantity fields remain literal, with no inferred item table',async()=>{
 const raw='Pedido de venda 123\nProduto: Trufas\nQuantidade: 30\nValor unitário: R$ 1,00\nValor total: R$ 30,00';
 for(const mime of ['image/png','image/jpeg']){
  const r=await summaryResult(raw,90,mime);
  assert.equal(r.documentKind,'Pedido');assert.equal(r.documentItems.length,0);
  assert.deepEqual(r.hints.map(h=>[h.label,h.value,h.line]).sort((a,b)=>a[2]-b[2]),[['Produto','Trufas',2],['Quantidade declarada','30',3],['Valor unitário','R$ 1,00',4],['Valor total','R$ 30,00',5]]);
  assert.equal(r.authority,'consultivo_nao_homologado');
 }
 console.log('CRM_IMG032_NO_INFERRED_IMAGE_TABLE_PASS');
});

test('CRM20 C2: explicit installment total remains distinct from sale value and settlement',async()=>{
 const raw=observedCardFixture.replace('Pagamento 1x R$ 123,45 (R$ 123,45)','Pagamento 3x R$ 69,48 (R$ 208,45)');
 for(const mime of ['image/png','image/jpeg']){
  const r=await summaryResult(raw,90,mime);
  assert.equal(r.documentKind,'Comprovante de pagamento');
  assert.equal(r.authority,'consultivo_nao_homologado');
  assert.deepEqual(r.hints.map(h=>[h.label,h.value,h.line]),[['Total cobrado no cartão','R$ 208,45',2],['Data/hora declarada','10/11/2026 10:30',6],['Parcelamento declarado','3x',2]]);
  assert.ok(r.hints.every(h=>raw.split('\n')[h.line-1].includes(h.value)));
 }
 for(const bad of [raw.replace('208,45','192,00'),raw.replace('3x','99x'),raw.replace('69,48','0,00'),raw+'\nTotal: R$ 192,00',raw.replace(' (R$ 208,45)','')]){
  const r=await summaryResult(bad);assert.equal(r.documentKind,'Tipo não identificado');assert.equal(r.hints.length,0);
 }
 const low=await summaryResult(raw,59);assert.equal(low.hints.length,0);assert.equal(low.documentKind,'Tipo não identificado');
 const pdf=await summaryResult(raw,90,'application/pdf');assert.equal(pdf.hints.length,0);assert.equal(pdf.imageQuality,undefined);
});
