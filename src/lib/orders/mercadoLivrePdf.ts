// MP-F03.1 — read one original digital Mercado Livre shipping PDF locally.
export type PdfText = { str: string; x: number; y: number };
export type MercadoLivrePdf = {
  shipmentId: string; sellerId: string; sender: string; buyer: string; city: string;
  address: string; postalCode: string; dispatchDate: string; documentDate: string;
  declarationNumber: string; declarationSeries: string; declarationAccessKey: string; itemIdentifiers: string[]; documentSha256?: string;
  items: { sku: string; title: string; quantity: number }[];
};
const one = (values: string[], label: string) => {
  const unique = [...new Set(values.filter(Boolean))];
  if (unique.length !== 1) throw Error('PDF: ' + label + ' ausente ou ambíguo.');
  return unique[0];
};
const matches = (text: string, pattern: RegExp) => Array.from(text.matchAll(pattern), x => x[1]);
export function parseMercadoLivrePdf(pages: PdfText[][]): MercadoLivrePdf {
  const text = pages.map(page => page.map(x => x.str).join(' ')).join('\n');
  if (!/DACE|Mercado\s*Livre/i.test(text)) throw Error('Formato de etiqueta Mercado Livre não reconhecido.');
  const shipmentId = one(matches(text, /\bEnvio\s*:\s*(\d{6,14}(?:\s+\d{3,6})?)(?!\d)/gi).map(x=>x.replace(/\s/g,'')), 'envio');
  const sellerId = one(matches(text, /#\s*(\d{8,14})\b/g), 'vendedor');
  const items: MercadoLivrePdf['items'] = [];
  for (const page of pages) {
    // The picking page places title and quantity in adjacent rows. Reject
    // ambiguous multi-line layouts rather than pair unrelated quantities.
    const skus = page.filter(x => /\bML-00[1-5]-\d{3}\b/i.test(x.str));
    if (!skus.length) continue;
    const qty = page.filter(x => /\bQuantidade\s*:/i.test(x.str)).map(x => {
      const direct = x.str.match(/Quantidade\s*:\s*(\d+)\b/i);
      const near = page.filter(z => z.x>x.x && Math.abs(z.y-x.y)<3 && /^\d+$/.test(z.str.trim())).sort((a,b)=>a.x-b.x)[0];
      return { y:x.y, quantity:Number(direct?.[1] ?? near?.str ?? 0) };
    });
    if(qty.length!==skus.length) throw Error('PDF: quantidade de linhas de produto não confere.');
    const sorted=skus.slice().sort((a,b)=>b.y-a.y);
    const quantities=qty.slice().sort((a,b)=>b.y-a.y);
    sorted.forEach((line,i)=>{
      const sku=line.str.match(/\bML-00[1-5]-\d{3}\b/i)![0].toUpperCase();
      const title=page.filter(x=>Math.abs(x.y-line.y)<3 && x.x<=line.x && line.x-x.x<400)
        .sort((a,b)=>a.x-b.x).map(x=>x.str).join(' ').replace(/\|?\s*ML-00[1-5]-\d{3}\b/i,'').trim();
      const quantity=quantities[i].quantity;
      if (!Number.isSafeInteger(quantity)||quantity<1||quantity>10000||Math.abs(line.y-quantities[i].y)>60) throw Error('PDF: quantidade inválida ou sem vínculo inequívoco.');
      items.push({sku,title,quantity});
    });
  }
  if(!items.length) throw Error('PDF sem página de produtos/SKU. Inclua a folha de separação.');
  const take=(pattern:RegExp)=>text.match(pattern)?.[1]?.trim()??'';
  const document=take(/DATA DE EMISS[ÃA]O\s*:\s*(\d{2}-\d{2}-\d{4})/i);
  const documentDate=document?document.split('-').reverse().join('-'):'';
  const dispatch=take(/Despachar\s*:\s*\S+\s+(\d{1,2})\/[a-z]{3}/i);
  const month=take(/Despachar\s*:\s*\S+\s+\d{1,2}\/([a-z]{3})/i).toLowerCase();
  const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
  const pt=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
  const mi=Math.max(months.indexOf(month),pt.indexOf(month));
  const dispatchDate=documentDate&&dispatch&&mi>=0&&Number(dispatch)>0&&Number(dispatch)<=31?documentDate.slice(0,4)+'-'+String(mi+1).padStart(2,'0')+'-'+dispatch.padStart(2,'0'):'';
  return {shipmentId,sellerId,declarationNumber:take(/N[º°o]\s*(\d+)\s*S[ÉE]RIE/i),declarationSeries:take(/S[ÉE]RIE\s*(\d+)\b/i),declarationAccessKey:take(/Chave de Acesso DC-e\s*(\d{44})\b/i),itemIdentifiers:matches(text,/\b([A-Z0-9]{24,28})\b/g).filter(x=>/[A-Z]/.test(x)&&/\d/.test(x)),sender:take(/NOME REMETENTE\s*:\s*(.*?)\s+CIDADE-UF REMETENTE/i),
    buyer:take(/NOME DESTINAT[ÁA]RIO\s*:\s*(.*?)\s+CIDADE-UF DESTINAT[ÁA]RIO/i),
    city:take(/CIDADE-UF DESTINAT[ÁA]RIO\s*:\s*(.*?)\s+ENDERE[ÇC]O DESTINAT[ÁA]RIO/i),
    address:take(/ENDERE[ÇC]O DESTINAT[ÁA]RIO\s*:\s*(.*?)\s*-?\s*CEP\s*:/i),
    postalCode:take(/ENDERE[ÇC]O DESTINAT[ÁA]RIO\s*:[\s\S]*?CEP\s*:\s*(\d{5}-?\d{3})/i),
    dispatchDate,documentDate,items};
}
export async function readMercadoLivrePdf(file:File) {
  const bytes=await file.arrayBuffer();
  if(bytes.byteLength>5*1024*1024||new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-') throw Error('Selecione o PDF original de até 5 MB.');
  const pdfjs=await import('pdfjs-dist/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc=(await import('pdfjs-dist/build/pdf.worker.mjs?url')).default;
  const task=pdfjs.getDocument({data:new Uint8Array(bytes.slice(0)),isEvalSupported:false});
  try {
    const doc=await task.promise;
    if(doc.numPages<1||doc.numPages>20) throw Error('Importe um envio por PDF, até 20 páginas.');
    const pages:PdfText[][]=[];
    for(let i=1;i<=doc.numPages;i++){
      const page=await doc.getPage(i),content=await page.getTextContent();
      pages.push(content.items.flatMap(item=>'str' in item&&'transform' in item?[{str:item.str,x:item.transform[4],y:item.transform[5]}]:[]));
      page.cleanup();
    }
    const parsed=parseMercadoLivrePdf(pages);
    return {...parsed,documentSha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('')};
  } finally { await task.destroy(); }
}
export async function shipmentRequestKey(shipmentId:string) {
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('mercado-livre:shipment:'+shipmentId)));
  bytes[6]=(bytes[6]&15)|80; bytes[8]=(bytes[8]&63)|128;
  const h=Array.from(bytes.slice(0,16),x=>x.toString(16).padStart(2,'0')).join('');
  return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
}
