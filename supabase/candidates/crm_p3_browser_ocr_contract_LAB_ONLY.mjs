// P3.4 candidate. Not imported by active CRM. The engine is injected ONLY
// by a trusted, bundled adapter; never use a CDN or caller-supplied URL.
export const OCR_LIMITS=Object.freeze({bytes:5242880,pages:10,pagePixels:12000000,totalPixels:30000000,chars:20000,hints:30,pageMs:30000,totalMs:90000});
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const cancelError=()=>new Error('Leitura cancelada ou autorização indisponível.');
function scope(signal,ms){
 const ctl=new AbortController(),abort=()=>ctl.abort();
 if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
 const timer=setTimeout(abort,ms);
 return {signal:ctl.signal,close(){clearTimeout(timer);signal?.removeEventListener('abort',abort);ctl.abort()}};
}
function bounded(signal,operation){
 if(signal.aborted)return Promise.reject(cancelError());
 return new Promise((resolve,reject)=>{
  const abort=()=>reject(cancelError());signal.addEventListener('abort',abort,{once:true});
  Promise.resolve().then(()=>{if(signal.aborted)throw cancelError();return operation()}).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
 });
}
const labels=new Map([['nome fantasia','Nome fantasia'],['cidade','Cidade'],['produto','Produto'],['quantidade','Quantidade declarada']]);
export function ocrHints(text,page,confidence){
 const result=[];let line=0;
 for(const raw of text.split(/\r?\n/)){line++;const m=/^([^:]{1,40}):\s*(.{1,100})$/.exec(raw.trim());if(!m)continue;
 const label=labels.get(m[1].toLocaleLowerCase('pt-BR')),value=m[2];
 if(!label||!/^[\p{L}\p{N} .,'()-]+$/u.test(value)||/\d{4}|(?:\d[. -]*){7}|cpf|cnpj|pix|senha|token|ignore|instruc|prompt|sistema/i.test(value))continue;
 result.push({label,value,source:'ocr',page,line,confidence:typeof confidence==='number'&&Number.isFinite(confidence)&&confidence>=0&&confidence<=100?confidence:null,confidenceScope:'page'});
 }
 return result;
}
/** Contract for future browser WASM adapter. rasterize must validate actual
 * file format/dimensions before decode, yield bounded pages, and close resources.
 * recognize runs in an isolated worker, returns text/confidence, never sends bytes.
 * authorize must call the trusted backend, not a checkbox or display role.
 * Result is consultive and transient; no writer, fetch, storage, or DOM here.
 */
export async function reviewPrivateOcr(input,config,ports,outerSignal){
 if((config?.labOnly!==true&&config?.pilotOnly!==true)||config?.enabled!==true||!input?.confirmed||!uuid(input.assetId)||!uuid(input.conversationId)||!uuid(input.contactId))throw cancelError();
 const total=scope(outerSignal,OCR_LIMITS.totalMs);let bytes,worker,raster,closed=false;
 const hints=[];let pages=0,pixels=0,chars=0,partial=false;
 const dispose=()=>{closed=true;worker?.terminate();raster?.close()};
 total.signal.addEventListener('abort',dispose,{once:true});
 const authorize=()=>bounded(total.signal,()=>ports.authorize({assetId:input.assetId,contactId:input.contactId,conversationId:input.conversationId,purpose:'ocr'},total.signal));
 try{
  if(!await authorize())throw cancelError();
  const file=await bounded(total.signal,()=>ports.readPrivate(input.assetId,'ocr',total.signal));
  if(!file||!(file.bytes instanceof Uint8Array)||file.bytes.length<1||file.bytes.length>OCR_LIMITS.bytes||!['application/pdf','image/png','image/jpeg'].includes(file.mime))throw Error('Formato ou tamanho incompatível.');
  bytes=file.bytes;
  raster=await bounded(total.signal,async()=>{const resource=await ports.rasterize(bytes,file.mime,OCR_LIMITS,total.signal);if(closed||total.signal.aborted){resource.close();throw cancelError()}return resource});
  if(!Number.isSafeInteger(raster.pageCount)||raster.pageCount<1)throw Error('Páginas inválidas.');
  partial=raster.pageCount>OCR_LIMITS.pages;
  worker=await bounded(total.signal,async()=>{const resource=await ports.createWorker(total.signal);if(closed||total.signal.aborted){resource.terminate();throw cancelError()}return resource});
  for(let index=1;index<=Math.min(raster.pageCount,OCR_LIMITS.pages);index++){
   if(!await authorize())throw cancelError();
   const pageScope=scope(total.signal,OCR_LIMITS.pageMs);let page;
   try{
    page=await bounded(pageScope.signal,async()=>{const resource=await raster.page(index,pageScope.signal);if(pageScope.signal.aborted){resource.close();throw cancelError()}return resource});
    const n=page.width*page.height;
    if(!Number.isSafeInteger(n)||!Number.isSafeInteger(page.width)||!Number.isSafeInteger(page.height)||page.width<1||page.height<1||n>OCR_LIMITS.pagePixels||pixels+n>OCR_LIMITS.totalPixels){partial=true;break}
    pixels+=n;
    const result=await bounded(pageScope.signal,()=>worker.recognize(page.image,pageScope.signal));
    if(typeof result?.text!=='string')throw Error('Resultado OCR inválido.');
    if(!await authorize())throw cancelError();
    pages++;
    if(chars+result.text.length>OCR_LIMITS.chars){partial=true;break}
    chars+=result.text.length;
    const extracted=ocrHints(result.text,index,result.confidence);
    if(!result.text.trim())partial=true;
    if(hints.length+extracted.length>OCR_LIMITS.hints)partial=true;
    hints.push(...extracted.slice(0,OCR_LIMITS.hints-hints.length));
   }finally{page?.close();pageScope.close()}
  }
  if(!await authorize())throw cancelError();
  return {assetId:input.assetId,source:'ocr',pages,partial,hints,authority:'consultivo_nao_homologado'};
 }finally{
  total.signal.removeEventListener('abort',dispose);dispose();bytes?.fill(0);total.close();
 }
}
