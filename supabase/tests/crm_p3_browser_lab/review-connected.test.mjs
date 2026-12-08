import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {stripTypeScriptTypes} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,extname} from 'node:path';
import {randomUUID,randomBytes,createHmac} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {createLabPorts} from '../crm_p3_connected_ports_LAB_ONLY.mjs';
import {privateInbound} from '../../candidates/crm_p3_private_adapters_LAB_ONLY.mjs';
import {reviewGateway} from './review-gateway.mjs';
const work=process.env.CRM_P2_WORKSPACE;assert.ok(work?.startsWith('/tmp/crm-p2-disposable-'));
assert.equal(process.env.CRM_P3_LAB_ONLY,'YES');
const env=Object.fromEntries(readFileSync(work+'/status.private','utf8').split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1).trim().replace(/^"|"$/g,'')]}));
const db='supabase_db_crm-p2-isolated-lab';
assert.equal(execFileSync('docker',['ps','--filter','name=^/'+db+'$','--format','{{.Names}}'],{encoding:'utf8'}).trim(),db);
const sql=source=>execFileSync('docker',['exec','-i',db,'psql','-X','-A','-t','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],{input:source,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();
sql(readFileSync('../../candidates/crm_p3_review_context_LAB_ONLY.sql','utf8'));sql("NOTIFY pgrst, 'reload schema';");await new Promise(r=>setTimeout(r,3000));
const imageExtension=process.env.CRM_PRE_P4_IMAGE_LAB_ONLY==='YES';
const secret=randomBytes(32).toString('hex'),conf={enabled:true,labOnly:true,allowImages:imageExtension};
const ports=createLabPorts({labOnly:true,api:env.API_URL,anon:env.ANON_KEY,service:env.SERVICE_ROLE_KEY,fixtureSecret:secret,allowImages:imageExtension});
const manifest=JSON.parse(readFileSync('dist/manifest.json'));
const allowed=new Set(manifest.assets.map(a=>'/'+a.path));allowed.add('/');
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.gz':'application/octet-stream','.json':'application/json'};
// Serve exact production entry and stripped production transport/projection only
// on this isolated lab server; these fixtures are never distributed to production.
const historicalTestModules=new Map([
 ['/panel-entry.mjs',readFileSync('panel-entry.mjs','utf8')],
 ['/historical-test-transport.mjs',stripTypeScriptTypes(readFileSync('../../../src/lib/crm/historicalDocumentReview.ts','utf8'))],
 ['/historical-test-evidence.mjs',stripTypeScriptTypes(readFileSync('../../../src/lib/crm/privateDocumentAssistantEvidence.ts','utf8'))]
]);
const external=[],pageErrors=[];let delayRead=false,readStarted=false,revokeAfterRead=false,reads=0,holdPdfBody=false,bodyPending=false,workerDuringBody=false,holdImageRead=false,observeImageStartup=false,ocrDuringRead=false;
const server=createServer(async(req,res)=>{
 const path=req.url;const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; img-src 'self' blob: data:; style-src 'none'; font-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"};
 try{
  if(req.method==='POST'&&['/lab/ocr/authorize','/lab/ocr/read'].includes(path)){
   const ctl=new AbortController();res.once('close',()=>{if(!res.writableEnded)ctl.abort()});
   const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>1024){res.writeHead(404,headers);return res.end()}chunks.push(chunk)}
   if(path.endsWith('/read')){readStarted=true;reads++;if(delayRead)await new Promise(r=>setTimeout(r,900));if(holdImageRead){holdImageRead=false;for(let i=0;i<100&&!ocrDuringRead&&!res.destroyed;i++)await new Promise(r=>setTimeout(r,30));}}
   const response=await reviewGateway(new Request('http://127.0.0.1'+path,{method:'POST',headers:{authorization:req.headers.authorization||''},body:Buffer.concat(chunks),signal:ctl.signal}),ports,conf,path.endsWith('/read')?'read':'authorize');
   if(path.endsWith('/read')&&response.ok&&revokeAfterRead){revokeAfterRead=false;revoke()}
   if(ctl.signal.aborted||res.destroyed){await response.body?.cancel();return}
   const bytes=Buffer.from(await response.arrayBuffer());
   // Worker and read requests may reach the server in either order. Observe from
   // the start of this isolated analysis until its read response is sent.
   if(path.endsWith('/read')&&observeImageStartup)observeImageStartup=false;
   res.writeHead(response.status,{...headers,'Content-Type':response.headers.get('content-type')||'application/octet-stream'});if(path.endsWith('/read')&&response.ok&&holdPdfBody&&response.headers.get('content-type')==='application/pdf'){
    holdPdfBody=false;bodyPending=true;res.flushHeaders();res.write(bytes.subarray(0,8));
    try{for(let i=0;i<100&&!workerDuringBody&&!res.destroyed;i++)await new Promise(r=>setTimeout(r,30));}
    finally{bodyPending=false}
    return res.end(bytes.subarray(8));
   }
   return res.end(bytes);
  }
  if(req.method==='GET'&&historicalTestModules.has(path)){res.writeHead(200,{...headers,'Content-Type':'text/javascript'});return res.end(historicalTestModules.get(path))}
  if(req.method!=='GET'||!allowed.has(path)){res.writeHead(404,headers);return res.end()}
  if(path==='/pdf/pdf.worker.mjs'&&bodyPending)workerDuringBody=true;
  if(path==='/ocr/worker.min.js'&&observeImageStartup)ocrDuringRead=true;
  const file=path==='/'?'review.html':path.slice(1);
  res.writeHead(200,{...headers,'Content-Type':types[extname(file)]||'application/octet-stream'});res.end(readFileSync(resolve('dist',file)));
 }catch{if(!res.headersSent)res.writeHead(404,headers);res.end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
let browser,a,ctx;
const revoke=()=>sql("UPDATE crm_p2_private.access_grants SET revoked_at=now() WHERE auth_user_id='"+a.id+"' AND purpose='ocr';");
const restore=()=>sql("UPDATE crm_p2_private.access_grants SET revoked_at=NULL WHERE auth_user_id='"+a.id+"' AND purpose='ocr';");
async function identity(){
 const email='crm-p35-'+randomUUID()+'@example.test',password=randomBytes(24).toString('hex');
 const call=async(path,body,token)=>{const res=await fetch(env.API_URL+path,{method:'POST',redirect:'error',headers:{apikey:token,authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});assert.ok(res.ok,'local auth');return res.json()};
 const user=await call('/auth/v1/admin/users',{email,password,email_confirm:true},env.SERVICE_ROLE_KEY);
 const auth=await call('/auth/v1/token?grant_type=password',{email,password},env.ANON_KEY);
 return {id:user.id,token:auth.access_token};
}
try{
 browser=await chromium.launch({headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run']});
 const context=await browser.newContext({serviceWorkers:'block'});
 await context.route('**/*',route=>{if(route.request().url().startsWith(origin+'/'))return route.continue();external.push(route.request().url());return route.abort()});
 context.on('request',request=>{if(!request.url().startsWith(origin+'/')&&!request.url().startsWith('blob:'))external.push(request.url())});
 const page=await context.newPage();page.on('pageerror',e=>pageErrors.push(e.message));
 await page.goto(origin);await page.waitForFunction(()=>window.reviewReady===true);
 assert.equal(await page.evaluate(()=>typeof globalThis.Tesseract),'undefined');
 const textPdf=await page.evaluate(()=>window.runSyntheticTextPdf());
 assert.equal(textPdf.workerCalls,0);assert.equal(textPdf.authorizations,3);assert.equal(textPdf.bytesCleared,true);
 assert.equal(textPdf.result.pages,1);assert.equal(textPdf.result.textPages[0].source,'pdf_text');
 assert.equal(textPdf.result.documentKind,'Pedido');
 assert.match(textPdf.result.textPages[0].text,/Trufas/);
 assert.ok(textPdf.result.hints.some(h=>h.label==='Valor total'&&h.value==='R$ 850,00'&&h.source==='pdf_text'));
 assert.ok(textPdf.result.hints.some(h=>h.label==='Quantidade declarada'&&h.value==='1000 un'));
 assert.equal(await page.evaluate(()=>typeof globalThis.Tesseract),'undefined');
 console.log('CRM_ID01_ID02_TEXT_PDF_NO_WORKER_PASS');
 console.log('CRM_PRODUCTIVITY_TEXT_PDF_NO_EAGER_OCR_PASS');
 const tablePdf=await page.evaluate(()=>window.runSyntheticTextPdf(false,true));
 assert.equal(tablePdf.workerCalls,0);assert.equal(tablePdf.bytesCleared,true);assert.equal(tablePdf.result.itemsPartial,false);
 assert.deepEqual(tablePdf.result.documentItems.map(x=>[x.product,x.quantity,x.unitPrice,x.lineTotal,x.page]),[['Embalagem A','100 un','R$ 2,50','R$ 250,00',1],['Embalagem B','200','R$ 1,50','R$ 300,00',1]]);
 assert.ok(tablePdf.result.documentItems.every(x=>x.source==='pdf_text'&&x.row>0));
 console.log('CRM_DOCUMENT_ITEMS_REAL_TEXT_PDF_PASS');
 const numberedPdf=await page.evaluate(()=>window.runSyntheticTextPdf(false,'numbered'));
 assert.equal(numberedPdf.workerCalls,0);assert.equal(numberedPdf.result.itemsPartial,false);
 assert.deepEqual(numberedPdf.result.documentItems.map(x=>[x.product,x.code,x.unit,x.quantity,x.unitPrice,x.lineTotal]),[['Embalagem de exemplo longa','COD001','PCT','100,00','7,7805','778,05'],['Caixa de exemplo','COD002','CX','60,00','7,7805','466,83']]);
 assert.ok(numberedPdf.result.documentItems.every(x=>x.page===1&&x.rowKind==='text'&&x.endLine>=x.row));
 console.log('CRM_DOCUMENT_ITEMS_NUMBERED_MULTILINE_PASS');
 const pix=await page.evaluate(()=>window.runSyntheticTextPdf(true));
 assert.equal(pix.workerCalls,0);assert.equal(pix.result.documentKind,'Comprovante de pagamento');
 const pixHints=new Map(pix.result.hints.map(h=>[h.label,h.value]));
 assert.equal(pixHints.get('Valor declarado no comprovante'),'R$ 123,45');
 assert.equal(pixHints.get('Data/hora declarada'),'02/12/2026 10:00:00');
 assert.equal(pixHints.get('Descrição no comprovante'),'Pix Enviado');
 assert.equal(pixHints.get('Recebedor declarado'),'Empresa Ficticia');
 assert.equal(pixHints.get('CNPJ do recebedor'),'00.000.000/0001-00');
 assert.ok(!pix.result.hints.some(h=>h.label==='Conta'||h.label==='Agência'||h.value==='000000000'));
 assert.equal(pix.bytesCleared,true);
 console.log('CRM_ID02_PIX_MULTILINE_EVIDENCE_PASS');
 const pdf=new Uint8Array(await page.evaluate(()=>window.syntheticPdf()));
 a=await identity();const b=await identity(),contact=randomUUID(),other=randomUUID(),conv=randomUUID(),message=randomUUID();
 sql("INSERT INTO public.contacts VALUES ('"+contact+"'),('"+other+"'); INSERT INTO public.service_conversations VALUES ('"+conv+"','"+contact+"'); INSERT INTO public.service_messages VALUES ('"+message+"','"+conv+"','customer');");
 for(const [u,c] of [[a,contact],[b,other]])sql("INSERT INTO public.app_users VALUES ('"+randomUUID()+"','"+u.id+"',true,'Administrador'); INSERT INTO public.app_user_module_grants VALUES ('"+u.id+"','crm'); INSERT INTO crm_p2_private.access_grants VALUES ('"+u.id+"','"+c+"','read',now()+interval '1 hour',NULL),('"+u.id+"','"+c+"','ocr',now()+interval '1 hour',NULL);");
 const e={receiptId:randomUUID(),provider:'meta',direction:'inbound',sender:'customer',instance:'fixture-p35',externalMessageId:randomUUID(),mediaId:randomUUID(),messageId:message,conversationId:conv,contactId:contact,mime:'application/pdf'};
 const raw=JSON.stringify(e),sig='sha256='+createHmac('sha256',secret).update(raw).digest('hex');
 assert.equal(await ports.acceptSignedFixture(raw,sig,pdf),true);assert.equal((await privateInbound(e.receiptId,conf,ports)).state,'ready');
 const asset=sql("SELECT asset_id FROM crm_p2_private.reservations WHERE receipt_id='"+e.receiptId+"' AND state='ready';");assert.ok(asset);
 ctx={assetId:asset,contactId:contact,conversationId:conv,messageId:message};
 const open=async(config,scope,user)=>page.evaluate(x=>window.openReview(x.config,x.scope,x.token),{config,scope,token:user.token});
 const begin=async()=>{await page.locator('#ocr-confirm').check();await page.getByRole('button',{name:'Analisar documento'}).click()};
 const findings=page.getByLabel('Informações reconhecidas');
 const waitText=async text=>page.waitForFunction(t=>document.querySelector('[role=status]').textContent.includes(t),text,{timeout:120000});
 const empty=async()=>assert.equal(await findings.textContent(),'');
 await open({},ctx,a);assert.equal(await page.getByRole('button',{name:'Analisar documento'}).isDisabled(),true);assert.equal(reads,0);
 await open(conf,ctx,b);await begin();await waitText('indisponível');await empty();
 await open(conf,{...ctx,contactId:other},a);await begin();await waitText('indisponível');await empty();assert.equal(reads,0);
 await open(conf,ctx,b);await page.locator('#ocr-confirm').check();await page.getByRole('button',{name:'Visualizar primeira página'}).click();await waitText('Visualização indisponível');await empty();assert.equal(reads,0);
 await open(conf,ctx,a);await page.locator('#ocr-confirm').check();await page.getByRole('button',{name:'Visualizar primeira página'}).click();await waitText('Visualização disponível');
 assert.equal(await page.getByRole('img',{name:'Visualização privada da primeira página'}).count(),1);
 assert.equal(await page.evaluate(()=>window.readDocumentEvidence()),null);
 revoke();await waitText('Visualização removida');await empty();assert.equal(await page.getByRole('img',{name:'Visualização privada da primeira página'}).count(),0);restore();
 console.log('CRM_ID04_PRIVATE_PREVIEW_AND_REVOCATION_PASS');
 await open({...conf,historical:true},ctx,a);assert.equal(await page.getByRole('heading',{name:'Análise de anexo histórico'}).count(),1);assert.match(await page.getByLabel('Interpretação documental OCR').textContent(),/Referência legada da mensagem/);
 await open(conf,ctx,a);await begin();await waitText('Análise concluída');assert.match(await findings.textContent(),/Itapema/);assert.match(await findings.textContent(),/Trufas/);assert.match(await findings.textContent(),/página 1/);
 assert.equal(await page.evaluate(()=>typeof globalThis.Tesseract?.createWorker),'function');
 const originDetails=findings.locator('details').filter({has:page.getByText('Origem e detalhes da leitura',{exact:true})});
 assert.equal(await originDetails.count(),1);assert.equal(await originDetails.evaluate(e=>e.open),false);
 await findings.getByRole('button',{name:/Maior etapa:/}).click();
 assert.equal(await originDetails.evaluate(e=>e.open),true);
 const times=originDetails.locator('details').filter({has:page.getByText('Tempo por etapa',{exact:true})});assert.equal(await times.count(),1);assert.equal(await times.evaluate(e=>e.open),true);
 assert.match(await times.innerText(),/Autorizações: \d+\.\d{2} s/);assert.match(await times.innerText(),/Reconhecimento OCR: \d+\.\d{2} s/);assert.match(await times.innerText(),/Total: \d+\.\d{2} s/);
 assert.match(await times.innerText(),/Recebimento do corpo: \d+\.\d{2} s/);
 console.log('CRM_PRODUCTIVITY_STAGE_TIMINGS_AND_COMPACT_ORIGIN_PASS');
 console.log('CRM_RUNTIME_VISIBLE_TIMING_BREAKDOWN_PASS');
 await page.locator('#ocr-reviewed').check();
 assert.equal(await page.getByRole('button',{name:/salvar/i}).count(),0);
 assert.equal(await page.evaluate(()=>window.readDocumentEvidence()),null);
 await page.getByRole('button',{name:'Usar informações no Assistente CRM'}).click();
 await page.waitForFunction(()=>window.readDocumentEvidence()?.authority==='consultivo_nao_homologado');
 assert.ok((await page.evaluate(()=>window.readDocumentEvidence())).hints.some(h=>h.label==='Produto'));
 console.log('CRM_ID03_REVIEWED_DOCUMENT_HANDOFF_PASS');
 await page.getByRole('button',{name:'Fechar resultado'}).click();await empty();
 assert.ok((await page.evaluate(()=>window.readDocumentEvidence()))?.hints.some(h=>h.label==='Produto'),'closing visual result preserves reviewed handoff');
 console.log('CRM_R06_CLOSE_RESULT_RETAINS_HANDOFF_PASS');
 revoke();await waitText('Autorização indisponível');await empty();assert.equal(await page.evaluate(()=>window.readDocumentEvidence()),null);restore();
 await open(conf,ctx,a);delayRead=true;readStarted=false;await begin();for(let i=0;i<50&&!readStarted;i++)await new Promise(r=>setTimeout(r,100));assert.ok(readStarted);assert.equal(await page.getByText(/Tempo decorrido:/).isVisible(),true);await page.getByRole('button',{name:'Cancelar análise'}).click();await waitText('cancelada');await page.waitForTimeout(1200);await empty();assert.equal(await page.getByText(/Tempo decorrido:/).count(),0);
 await open(conf,ctx,a);readStarted=false;await begin();for(let i=0;i<50&&!readStarted;i++)await new Promise(r=>setTimeout(r,100));assert.ok(readStarted);await page.evaluate(x=>window.switchReview(x),{...ctx,contactId:other});await waitText('Atendimento alterado');await page.waitForTimeout(1200);await empty();delayRead=false;
 await open(conf,ctx,a);revokeAfterRead=true;await begin();await waitText('indisponível');await empty();restore();
 await open(conf,ctx,a);await begin();await waitText('Análise concluída');await page.getByRole('button',{name:'Fechar resultado'}).click();await empty();
 const tableBytes=new Uint8Array(await page.evaluate(()=>window.syntheticTablePdf()));
 const tableMessage=randomUUID();sql("INSERT INTO public.service_messages VALUES ('"+tableMessage+"','"+conv+"','customer');");
 const tableEvent={...e,receiptId:randomUUID(),externalMessageId:randomUUID(),mediaId:randomUUID(),messageId:tableMessage};
 const tableRaw=JSON.stringify(tableEvent),tableSig='sha256='+createHmac('sha256',secret).update(tableRaw).digest('hex');
 assert.equal(await ports.acceptSignedFixture(tableRaw,tableSig,tableBytes),true);
 assert.equal((await privateInbound(tableEvent.receiptId,conf,ports)).state,'ready');
 const tableAsset=sql("SELECT asset_id FROM crm_p2_private.reservations WHERE receipt_id='"+tableEvent.receiptId+"' AND state='ready';");assert.ok(tableAsset);
 await open(conf,{...ctx,assetId:tableAsset,messageId:tableMessage},a);holdPdfBody=true;await begin();await waitText('Análise concluída');
 assert.equal(workerDuringBody,true,'PDF engine starts during authorized body reception');
 await findings.getByRole('button',{name:/Maior etapa:/}).click();
 const pdfTimes=await findings.locator('details').filter({has:page.getByText('Tempo por etapa',{exact:true})}).last().innerText();
 assert.match(pdfTimes,/Espera pelo motor PDF: \d+\.\d{2} s/);
 assert.match(pdfTimes,/Abertura do PDF: \d+\.\d{2} s/);
 await findings.getByText('Detalhes das autorizações (já incluídos em Autorizações)',{exact:true}).click();
 const authTimes=await findings.locator('details').filter({has:page.getByText('Detalhes das autorizações (já incluídos em Autorizações)',{exact:true})}).last().innerText();
 assert.match(authTimes,/Autorização 1 — Antes da leitura: \d+\.\d{2} s/);assert.match(authTimes,/Autorização 2 — Após a leitura: \d+\.\d{2} s/);assert.match(authTimes,/Autorização 3 — Antes de entregar o resultado: \d+\.\d{2} s/);assert.equal((authTimes.match(/Autorização \d+ —/g)||[]).length,3);console.log('CRM_IMG015_THREE_AUTHORIZATION_TIMINGS_PASS');
 console.log('CRM_PDF_PREPARATION_OVERLAP_PASS');
 const itemTable=page.getByRole('table',{name:'Itens reconhecidos no documento'});
 assert.equal(await itemTable.getByRole('columnheader').count(),4);
 assert.equal(await itemTable.locator('tbody tr').count(),2);
 assert.match(await itemTable.textContent(),/COD001/);assert.match(await itemTable.textContent(),/100,00 PCT/);assert.match(await itemTable.textContent(),/7,7805/);assert.match(await itemTable.textContent(),/Página 1 · linhas/);
 await page.getByRole('button',{name:'Fechar resultado'}).click();await empty();
 console.log('CRM_RUNTIME_COMPACT_ITEM_TABLE_PASS');
 if(imageExtension){
  sql(readFileSync('../../candidates/crm_pre_p4_image_contract_LAB_ONLY.sql','utf8'));
  const bucket=await fetch(env.API_URL+'/storage/v1/bucket/crm-documents-private',{method:'PUT',headers:{apikey:env.SERVICE_ROLE_KEY,authorization:'Bearer '+env.SERVICE_ROLE_KEY,'Content-Type':'application/json'},body:JSON.stringify({public:false,file_size_limit:5242880,allowed_mime_types:['application/pdf','text/plain','image/png','image/jpeg']})});assert.ok(bucket.ok,'local bucket extension');
  for(const [mime,variant] of [['image/png','document'],['image/jpeg','document'],['image/png','blank'],['image/jpeg','payment_summary'],['image/jpeg','observed_card']]){
   const bytes=new Uint8Array(await page.evaluate(([m,v])=>window.syntheticImage(m,v),[mime,variant]));
   const newMessage=randomUUID();sql("INSERT INTO public.service_messages VALUES ('"+newMessage+"','"+conv+"','customer');");
   const imageEvent={...e,receiptId:randomUUID(),externalMessageId:randomUUID(),mediaId:randomUUID(),messageId:newMessage,mime};
   const rawImage=JSON.stringify(imageEvent),sigImage='sha256='+createHmac('sha256',secret).update(rawImage).digest('hex');
   assert.equal(await ports.acceptSignedFixture(rawImage,sigImage,bytes),true);
   assert.equal((await privateInbound(imageEvent.receiptId,{enabled:true,labOnly:true},ports)).state,'ignored');
   assert.equal((await privateInbound(imageEvent.receiptId,conf,ports)).state,'ready');
   const imageAsset=sql("SELECT asset_id FROM crm_p2_private.reservations WHERE receipt_id='"+imageEvent.receiptId+"' AND state='ready';");assert.ok(imageAsset);
   const imageCtx={...ctx,assetId:imageAsset,messageId:newMessage};
   await open(conf,imageCtx,b);await begin();await waitText('indisponível');await empty();
   await open({...conf,imageHint:true},imageCtx,a);ocrDuringRead=false;holdImageRead=true;observeImageStartup=true;await begin();await waitText('Análise concluída');assert.equal(observeImageStartup,false,'authorized read response was sent');assert.equal(ocrDuringRead,true,'OCR worker requested before authorized image read response');await findings.getByRole('button',{name:/Maior etapa:/}).click();assert.match(await findings.textContent(),/Inicialização OCR completa \(inclui tempo em paralelo; não somar ao total\): \d+\.\d{2} s/);const quality=findings.getByRole('region',{name:'Qualidade da leitura da imagem'});assert.equal(await quality.count(),1);
   if(variant==='blank'){assert.match(await quality.textContent(),/OCR não encontrou texto reconhecível/);await page.locator('#ocr-reviewed').check();assert.equal(await page.getByRole('button',{name:'Usar informações no Assistente CRM'}).count(),0);assert.equal(await page.evaluate(()=>window.readDocumentEvidence()),null);console.log('CRM_IMG02_EMPTY_IMAGE_NO_HANDOFF_PASS');}
   else if(variant==='payment_summary'||variant==='observed_card'){
    assert.match(await findings.textContent(),/Tipo provável: Comprovante de pagamento/);
    const date=variant==='observed_card'?'10/11/2026 10:30':'03/12/2026 09:30:00';
    assert.match(await quality.textContent(),/Campos reconhecidos/);assert.match(await findings.textContent(),/R\$ 123,45/);assert.ok((await findings.textContent()).includes(date));
    assert.equal(await page.evaluate(()=>window.readDocumentEvidence()),null);
    await page.locator('#ocr-reviewed').check();await page.getByRole('button',{name:'Usar informações no Assistente CRM'}).click();
    await page.waitForFunction(()=>window.readDocumentEvidence()?.authority==='consultivo_nao_homologado');
    const evidence=await page.evaluate(()=>window.readDocumentEvidence());assert.deepEqual(evidence.hints.map(h=>[h.label,h.value]),[['Valor declarado no comprovante','R$ 123,45'],['Data/hora declarada',date]]);
    if(variant==='observed_card'){assert.ok(evidence.hints.every(h=>h.page===1&&h.source==='ocr'&&Number.isSafeInteger(h.line)&&h.line>0));console.log('CRM_IMG031_OBSERVED_CARD_HANDOFF_PASS');}else console.log('CRM_IMG031_REVIEWED_RECEIPT_HANDOFF_PASS');
   }
   else{console.log('CRM_IMG01_OCR_OVERLAP_PASS',mime);assert.match(await findings.textContent(),/Itapema/);assert.match(await findings.textContent(),/Trufas/);assert.match(await quality.textContent(),/Campos reconhecidos/);assert.match(await quality.textContent(),/1200 × 450/);await page.locator('#ocr-reviewed').check();assert.equal(await page.getByRole('button',{name:'Usar informações no Assistente CRM'}).isEnabled(),true);assert.equal(await page.evaluate(()=>window.readDocumentEvidence()),null);console.log('CRM_PRE_P4_PRIVATE_IMAGE_PASS',mime);}
   await page.getByRole('button',{name:'Fechar resultado'}).click();await empty();
  }
 }
 if(imageExtension){
  const legacyScope={contactId:contact,conversationId:conv,messageId:randomUUID()};
  for(const mime of ['image/png','image/jpeg']){
   assert.equal(await page.evaluate(x=>window.openHistoricalReview(x.scope,x.actor,x.mime,true),{scope:legacyScope,actor:a.id,mime}),true);
   assert.equal(await page.getByRole('heading',{name:'Análise de anexo histórico'}).count(),1);
   assert.equal(await page.getByRole('button',{name:'Analisar documento'}).isDisabled(),true);
   await begin();await waitText('Análise concluída');
   assert.match(await findings.textContent(),/Tipo provável: Comprovante de pagamento/);
   assert.equal(await page.getByRole('button',{name:'Usar informações no Assistente CRM'}).isDisabled(),true);
   assert.equal(await page.evaluate(()=>window.readDocumentEvidence()),null);
   await page.locator('#ocr-reviewed').check();await page.getByRole('button',{name:'Usar informações no Assistente CRM'}).click();
   await page.waitForFunction(()=>window.readDocumentEvidence()?.origin==='historical_reference');
   const evidence=await page.evaluate(()=>window.readDocumentEvidence());
   assert.equal(evidence.kind,'Comprovante de pagamento');assert.equal(evidence.messageId,legacyScope.messageId);
   assert.deepEqual(evidence.fields.map(h=>[h.label,h.value]),[['Valor declarado no comprovante','R$ 123,45'],['Data/hora declarada','10/11/2026 10:30']]);
   assert.ok(evidence.fields.every(h=>h.page===1&&h.source==='ocr'&&h.line>=8));assert.ok(evidence.fields[1].line>evidence.fields[0].line);
   const stats=await page.evaluate(()=>window.historicalStats());assert.equal(stats.reads,1);assert.ok(stats.verifications>=6);
   assert.ok(!('textPages' in evidence));console.log('CRM_IMG031_HISTORICAL_PREAMBLE_HANDOFF_PASS',mime);
   const structured=await page.evaluate(()=>window.readHistoricalCommercialStructure());
   assert.deepEqual(structured.map(s=>s.id),['dates','amounts']);
   assert.deepEqual(structured.flatMap(s=>s.fields.flatMap(f=>f.occurrences)),[evidence.fields[1],evidence.fields[0]]);
   console.log('CRM_IMG032_HISTORICAL_STRUCTURE_PASS',mime);
   await page.evaluate(()=>window.revokeHistoricalReview());await waitText('Autorização indisponível');await empty();
   assert.equal(await page.evaluate(()=>window.readDocumentEvidence()),null);
   assert.equal(await page.evaluate(x=>window.openHistoricalReview(x.scope,x.actor,x.mime,false),{scope:legacyScope,actor:b.id,mime}),false);
   assert.equal((await page.evaluate(()=>window.historicalStats())).reads,0);
   assert.equal(await page.evaluate(()=>window.readHistoricalCommercialStructure()),null);
   console.log('CRM_IMG031_HISTORICAL_SCOPE_REVOCATION_PASS',mime);
  }
 }
 assert.equal(external.length,0);assert.equal(pageErrors.length,0,'browser errors '+pageErrors.join('; '));assert.equal(sql("SELECT count(*) FROM public.service_messages WHERE id='"+message+"';"),'1');
 writeFileSync('review-evidence.json',JSON.stringify({scope:'synthetic lab',formats:imageExtension?['application/pdf','image/png','image/jpeg']:['application/pdf'],tests:['default off','wrong contact JWT','context mismatch','real OCR','review without writer','revocation after display','cancel','switch contact','revocation during analysis','close'],externalRequests:external.length,reads},null,2));
 console.log('CRM_P3_5_CONNECTED_BROWSER_REVIEW_PASS');
}finally{await browser?.close();await new Promise(r=>server.close(r))}
