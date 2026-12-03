// Browser lab only, not imported by the active CRM.
import * as pdfjs from './pdf/pdf.mjs';
import {OCR_LIMITS,extractExplicitPdfItems} from './contract.mjs';
pdfjs.GlobalWorkerOptions.workerSrc=new URL('./pdf/pdf.worker.mjs',import.meta.url).href;
const ensure=(signal)=>{if(signal?.aborted)throw new Error('cancelled')};
const local=path=>new URL(path,import.meta.url).href;
function dimensions(bytes,mime){
 const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(mime==='image/png'){
  if(bytes.length<33||![137,80,78,71,13,10,26,10].every((x,i)=>bytes[i]===x)||dv.getUint32(8)!==13||String.fromCharCode(...bytes.subarray(12,16))!=='IHDR')throw Error('PNG inválido');
  return [dv.getUint32(16),dv.getUint32(20)];
 }
 if(mime!=='image/jpeg'||bytes.length<4||bytes[0]!==255||bytes[1]!==216)throw Error('JPEG inválido');
 for(let i=2;i+4<=bytes.length;){
  if(bytes[i++]!==255)throw Error('JPEG inválido');
  while(bytes[i]===255)i++;
  const marker=bytes[i++];
  if(marker===217||marker===218||i+2>bytes.length)break;
  const size=dv.getUint16(i);if(size<2||i+size>bytes.length)throw Error('JPEG truncado');
  if([192,193,194].includes(marker)){if(size<8)throw Error('JPEG inválido');return [dv.getUint16(i+5),dv.getUint16(i+3)]}
  i+=size;
 }
 throw Error('JPEG sem dimensões suportadas');
}
const pixelCheck=(w,h)=>{if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<1||h<1||w*h>OCR_LIMITS.pagePixels)throw Error('Limite de pixels')};
function canvas(w,h){pixelCheck(w,h);const c=document.createElement('canvas');c.width=w;c.height=h;return c}
const clear=c=>{c.width=0;c.height=0};
// Small ephemeral sample; a tonal range is not a legibility or orientation classifier.
function sampledToneRange(source){let sample;try{sample=canvas(64,64);const ctx=sample.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#fff';ctx.fillRect(0,0,64,64);ctx.drawImage(source,0,0,64,64);const data=ctx.getImageData(0,0,64,64).data;let min=255,max=0;for(let i=0;i<data.length;i+=4){const y=Math.round(.2126*data[i]+.7152*data[i+1]+.0722*data[i+2]);min=Math.min(min,y);max=Math.max(max,y)}data.fill(0);return max-min}catch{return null}finally{if(sample)clear(sample)}}
// Start only the fixed local PDF engine; no document bytes or context are supplied.
export function beginPdfPreparation(){
 const worker=pdfjs.PDFWorker.create({});
 const ready=worker.promise;void ready.catch(()=>{});
 let claimed=false,disposed=false;
 const destroy=()=>{if(!disposed){disposed=true;worker.destroy()}};
 return {take(){if(claimed||disposed)throw Error('Motor PDF indisponível');claimed=true;return {worker,ready,destroy}},dispose(){if(!claimed)destroy()}};
}
export async function rasterize(bytes,mime,limits,signal,warm,observePreparation){
 ensure(signal);
 if(bytes.length>limits.bytes||bytes.length<1)throw Error('Limite de arquivo');
 if(mime==='image/png'||mime==='image/jpeg'){
  const [w,h]=dimensions(bytes,mime);pixelCheck(w,h);
  let bitmap=await createImageBitmap(new Blob([bytes],{type:mime}),{imageOrientation:'none'});
  try{ensure(signal);pixelCheck(bitmap.width,bitmap.height);if(bitmap.width!==w||bitmap.height!==h)throw Error('Dimensões divergentes')}
  catch(e){bitmap.close();throw e}
  return {pageCount:1,async page(i,s){ensure(s);if(i!==1||!bitmap)throw Error('Página');const c=canvas(w,h);c.getContext('2d').drawImage(bitmap,0,0);return {width:w,height:h,image:c,sampledToneRange:sampledToneRange(c),close:()=>clear(c)}},close(){bitmap?.close();bitmap=null}};
 }
 if(mime!=='application/pdf'||!/^%PDF-[12]\.[0-9]/.test(new TextDecoder().decode(bytes.subarray(0,8))))throw Error('PDF inválido');
 const resource=warm?.take();
 let task,closed=false;
 const close=()=>{if(!closed){closed=true;signal?.removeEventListener('abort',close);if(task)void task.destroy().catch(()=>{}).finally(()=>resource?.destroy());else resource?.destroy()}};
 signal?.addEventListener('abort',close,{once:true});
 try{
  if(resource){
   const started=performance.now();await resource.ready;ensure(signal);
   observePreparation?.('Espera pelo motor PDF',performance.now()-started);
  }
  const opened=performance.now();
  task=pdfjs.getDocument({data:bytes.slice(),...(resource?{worker:resource.worker}:{}),disableRange:true,disableStream:true,disableAutoFetch:true,useWorkerFetch:false,useWasm:false,enableXfa:false,isEvalSupported:false,disableFontFace:true,useSystemFonts:false,stopAtErrors:true,maxImageSize:OCR_LIMITS.pagePixels,canvasMaxAreaInBytes:OCR_LIMITS.pagePixels*4});
  const pdf=await task.promise;ensure(signal);
  observePreparation?.(resource?'Abertura do PDF':'Abertura do PDF (inclui inicialização)',performance.now()-opened);
  async function textWithItems(i,s){
   ensure(s);const page=await pdf.getPage(i);
   try{
    const content=await page.getTextContent();ensure(s);
    let out='',previousY=null;
    for(const item of content.items){
     if(typeof item.str!=='string')continue;
     const y=item.transform?.[5];
     if(previousY!==null&&Number.isFinite(y)&&Math.abs(y-previousY)>3&&!out.endsWith('\n'))out+='\n';
     out+=item.str+(item.hasEOL?'\n':' ');
     previousY=Number.isFinite(y)?y:previousY;
     if(out.length>limits.chars)break;
    }
    return {text:out.trim(),table:extractExplicitPdfItems(content.items,i)};
   }finally{page.cleanup()}
  }
  return {pageCount:pdf.numPages,textWithItems,async text(i,s){return (await textWithItems(i,s)).text},async page(i,s){
   ensure(s);const page=await pdf.getPage(i);let c,render;
   const cancel=()=>render?.cancel();s?.addEventListener('abort',cancel,{once:true});
   try{
    ensure(s);const unit=page.getViewport({scale:1});
    if(!Number.isFinite(unit.width)||!Number.isFinite(unit.height)||unit.width<=0||unit.height<=0)throw Error('Página inválida');
    const scale=Math.min(2.5,3000/Math.max(unit.width,unit.height),Math.sqrt(limits.pagePixels/(unit.width*unit.height)));
    const viewport=page.getViewport({scale});const w=Math.ceil(viewport.width),h=Math.ceil(viewport.height);c=canvas(w,h);
    render=page.render({canvasContext:c.getContext('2d'),canvas:c,viewport});await render.promise;ensure(s);
    return {width:w,height:h,image:c,close(){clear(c);page.cleanup()}};
   }catch(e){if(c)clear(c);page.cleanup();throw e}
   finally{s?.removeEventListener('abort',cancel)}
  },close};
 }catch(e){close();throw e}
}
// Cache exclusively the two fixed traineddata models, never a worker, document, image or result.
// Namespace must change if the locked model release or OCR ABI changes.
export const OCR_MODEL_CACHE='crm-ocr-v1-tess6.0.1-core6.1.2-best-int4.0.0-por-eng1.0.0';
export async function createWorker(signal,observeStartup){
 ensure(signal);
 // Load the pinned same-origin library only for pages requiring OCR.
 const libraryStarted=performance.now();
 if(!globalThis.Tesseract)await import('./ocr/tesseract.min.js');
 observeStartup?.('Biblioteca OCR',performance.now()-libraryStarted);
 ensure(signal);
 if(typeof globalThis.Tesseract?.createWorker!=='function')throw Error('OCR local indisponível');
 const stages=new Map(),labels={'loading tesseract core':'Carregamento do núcleo WASM','initializing tesseract':'Inicialização WASM','loading language traineddata':'Modelos de idioma','initializing api':'Inicialização da API OCR'};
 const logger=({status,progress})=>{if(!Object.hasOwn(labels,status))return;if(progress===0&&!stages.has(status))stages.set(status,performance.now());if(progress===1&&stages.has(status)){observeStartup?.(labels[status],performance.now()-stages.get(status));stages.delete(status)}};
 const worker=await globalThis.Tesseract.createWorker(['por','eng'],1,{
  workerPath:local('./ocr/worker.min.js'),corePath:local('./ocr/core'),langPath:local('./ocr/lang'),workerBlobURL:false,cacheMethod:'write',cachePath:OCR_MODEL_CACHE,gzip:true,legacyCore:false,legacyLang:false,logger,
 });
 if(signal?.aborted){await worker.terminate();throw Error('cancelled')}
 let closed=false;
 const terminate=()=>{if(!closed){closed=true;void worker.terminate().catch(()=>{})}};
 try{const started=performance.now();await worker.setParameters({tessedit_pageseg_mode:'6'});ensure(signal);observeStartup?.('Configuração OCR',performance.now()-started)}
 catch(e){terminate();throw e}
 return {async recognize(image,s){ensure(s);s?.addEventListener('abort',terminate,{once:true});try{const {data}=await worker.recognize(image);ensure(s);return {text:data.text,confidence:data.confidence}}finally{s?.removeEventListener('abort',terminate)}},terminate};
}
