import {parsePersonalPdfPages,type PdfPage} from './personalPdfPreview';
export async function readPersonalPdf(bytes:ArrayBuffer,kind:'bank'|'card'){
 if(bytes.byteLength>5*1024*1024||new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw Error('Selecione PDF digital original de até 5 MB.');
 const pdfjs=await import('pdfjs-dist/build/pdf.mjs');
 pdfjs.GlobalWorkerOptions.workerSrc=(await import('pdfjs-dist/build/pdf.worker.mjs?url')).default;
 const task=pdfjs.getDocument({data:new Uint8Array(bytes.slice(0)),isEvalSupported:false});
 try{
  const doc=await task.promise;
  if(doc.numPages<1||doc.numPages>30)throw Error('PDF deve conter até 30 páginas.');
  const pages:PdfPage[]=[];
  for(let i=1;i<=doc.numPages;i++){
   const page=await doc.getPage(i),content=await page.getTextContent();
   pages.push(content.items.flatMap(item=>'str' in item&&'transform' in item?[{str:item.str,x:item.transform[4],y:item.transform[5]}]:[]));
   page.cleanup();
  }
  return await parsePersonalPdfPages(pages,kind,async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))).map(x=>x.toString(16).padStart(2,'0')).join(''));
 }finally{await task.destroy();}
}
