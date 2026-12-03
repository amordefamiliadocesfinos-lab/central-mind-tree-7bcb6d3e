import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
const manifest=JSON.parse(readFileSync('dist/manifest.json'));
const allowed=new Set(manifest.assets.map(a=>'/'+a.path));allowed.add('/manifest.json');allowed.add('/');
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.gz':'application/octet-stream','.json':'application/json'};
const requests=[],external=[],pageErrors=[];
const server=createServer((req,res)=>{
 const path=req.url;if(req.method!=='GET'||!allowed.has(path)){res.writeHead(404);return res.end()}
 requests.push(path);
 const file=path==='/'?'index.html':path.slice(1);
 res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; img-src 'self' blob: data:; style-src 'none'; font-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"});
 res.end(readFileSync(resolve('dist',file)));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await chromium.launch({headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run']});
 const context=await browser.newContext({serviceWorkers:'block'});
 await context.route('**/*',route=>{if(route.request().url().startsWith(origin+'/'))return route.continue();external.push(route.request().url());return route.abort()});
 context.on('request',request=>{if(!request.url().startsWith(origin+'/')&&!request.url().startsWith('blob:'))external.push(request.url())});
 const page=await context.newPage();page.on('pageerror',e=>pageErrors.push(e.message));
 await page.goto(origin);await page.waitForFunction(()=>window.labReady===true);
 const results=[];let coldModelRequests=0;
 for(const mime of ['image/png','image/jpeg','application/pdf']){
  const before=requests.filter(x=>x.endsWith('.traineddata.gz')).length;
  const started=performance.now();const result=await page.evaluate(m=>window.runSyntheticOcr(m),mime);
  const modelRequests=requests.filter(x=>x.endsWith('.traineddata.gz')).length-before;
  if(mime==='image/png'){coldModelRequests=modelRequests;assert.equal(modelRequests,2,'cold model downloads')}
  else assert.equal(modelRequests,0,'warm model reuse without HTTP cache');
  console.log('CRM_IMG01_STATIC_MODELS_'+(mime==='image/png'?'COLD':'WARM')+'_PASS',mime,'modelRequests='+modelRequests,'elapsedMs='+Math.round(performance.now()-started));
  const hints=Object.fromEntries(result.hints.map(h=>[h.label,h.value]));
  assert.equal(hints['Cidade'],'Itapema',mime);assert.equal(hints['Produto'],'Trufas',mime);assert.equal(result.pages,1);assert.equal(result.source,'ocr');assert.equal(result.bytesCleared,true);
  assert.ok(result.hints.every(h=>h.source==='ocr'&&h.confidence>=0&&h.confidence<=100));
  if(mime!=='application/pdf'){assert.equal(result.imageQuality.status,'review_fields');assert.equal(result.imageQuality.width,1200);assert.equal(result.imageQuality.height,450);assert.ok(result.imageQuality.sampledToneRange>100)}else assert.equal(result.imageQuality,undefined);
  results.push({mime,hints:result.hints,pages:result.pages,partial:result.partial});console.log('CRM_BROWSER_OCR_PASS',mime);
 }
 const blank=await page.evaluate(()=>window.runSyntheticOcr('image/png','blank'));assert.equal(blank.imageQuality.status,'no_text');assert.equal(blank.hints.length,0);assert.equal(blank.imageQuality.sampledToneRange,0);assert.equal(blank.bytesCleared,true);
 const faded=await page.evaluate(()=>window.runSyntheticOcr('image/jpeg','low_contrast'));assert.ok(faded.imageQuality.sampledToneRange<100);assert.equal(faded.bytesCleared,true);if(faded.imageQuality.status==='review_fields'){const hints=Object.fromEntries(faded.hints.map(h=>[h.label,h.value]));assert.equal(hints['Cidade'],'Itapema');assert.equal(hints['Produto'],'Trufas')}else assert.equal(faded.hints.length,0);
 console.log('CRM_IMG02_REAL_IMAGE_QUALITY_PASS',JSON.stringify({blank:blank.imageQuality.status,faded:faded.imageQuality.status}));
 for(const mime of ['image/png','image/jpeg']){
  const receipt=await page.evaluate(m=>window.runSyntheticOcr(m,'payment_summary'),mime);
  assert.equal(receipt.documentKind,'Comprovante de pagamento');assert.equal(receipt.imageQuality.status,'review_fields');
  assert.deepEqual(receipt.hints.map(h=>[h.label,h.value]),[['Valor declarado no comprovante','R$ 123,45'],['Data/hora declarada','03/12/2026 09:30:00']]);
  for(const h of receipt.hints){assert.equal(h.page,1);assert.equal(receipt.textPages[0].text.split(/\r?\n/)[h.line-1].trim(),h.value)}
  assert.equal(receipt.bytesCleared,true);console.log('CRM_IMG031_REAL_OCR_RECEIPT_PASS',mime);
 }
 for(const mime of ['image/png','image/jpeg']){
  const card=await page.evaluate(m=>window.runSyntheticOcr(m,'observed_card'),mime);
  assert.equal(card.documentKind,'Comprovante de pagamento');assert.equal(card.imageQuality.status,'review_fields');
  assert.deepEqual(card.hints.map(h=>[h.label,h.value]),[['Valor declarado no comprovante','R$ 123,45'],['Data/hora declarada','10/11/2026 10:30']]);
  for(const h of card.hints){assert.equal(h.page,1);assert.ok(card.textPages[0].text.split(/\r?\n/)[h.line-1].includes(h.value))}
  assert.equal(card.bytesCleared,true);console.log('CRM_IMG031_OBSERVED_CARD_OCR_PASS',mime);
 }
 for(const mime of ['image/png','image/jpeg']){
  const card=await page.evaluate(m=>window.runSyntheticOcr(m,'card_preamble'),mime);
  const rows=card.textPages[0].text.split(/\r?\n/).filter(s=>s.trim());
  assert.equal(rows.findIndex(s=>s.trim().toLowerCase()==='resumo do pagamento'),6,'six nonempty lines before heading');
  assert.equal(card.documentKind,'Comprovante de pagamento');assert.equal(card.imageQuality.status,'review_fields');
  assert.deepEqual(card.hints.map(h=>[h.label,h.value]),[['Valor declarado no comprovante','R$ 123,45'],['Data/hora declarada','10/11/2026 10:30']]);
  for(const h of card.hints){assert.equal(h.page,1);assert.ok(card.textPages[0].text.split(/\r?\n/)[h.line-1].includes(h.value))}
  assert.equal(card.bytesCleared,true);console.log('CRM_IMG031_PREAMBLE_REAL_OCR_PASS',mime);
 }
 assert.equal(coldModelRequests,2);
 const modelKeys=await page.evaluate(async()=>{const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('keyval-store');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});try{return await new Promise((resolve,reject)=>{const req=db.transaction('keyval').objectStore('keyval').getAllKeys();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}finally{db.close()}});
 assert.deepEqual(modelKeys.sort(),['crm-ocr-v1-tess6.0.1-core6.1.2-best-int4.0.0-por-eng1.0.0/eng.traineddata','crm-ocr-v1-tess6.0.1-core6.1.2-best-int4.0.0-por-eng1.0.0/por.traineddata']);
 console.log('CRM_IMG01_STATIC_MODELS_ONLY_PASS');
 assert.equal(await page.evaluate(()=>window.rejectOversize()),true);
 assert.equal(external.length,0,'external request detected');assert.equal(pageErrors.length,0,'browser error '+pageErrors.join('; '));
 assert.ok(requests.some(x=>x.includes('/ocr/core/')));for(const lang of ['por','eng'])assert.ok(requests.includes('/ocr/lang/'+lang+'.traineddata.gz'));
 writeFileSync('evidence.json',JSON.stringify({scope:'synthetic browser laboratory only',network:'OS namespace loopback + browser route + CSP',packages:manifest.packages,assets:manifest.assets,results,externalRequests:external.length,localRequests:[...new Set(requests)],oversizeRejected:true},null,2));
 console.log('CRM_P3_WASM_REAL_BROWSER_PASS');
}finally{await browser?.close();await new Promise(r=>server.close(r))}
