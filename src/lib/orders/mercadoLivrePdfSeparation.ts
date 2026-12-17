// MP-F03: o PDF importado é o documento operacional principal.
type PdfOrder = {order_number?:string|null; operational_destination_details?:Record<string,unknown>|null};
type PdfDocument = {document_type:string; storage_bucket:string|null; storage_path:string|null; mime_type:string|null; file_size:number|null};
export function isMercadoLivrePdfOrder(order:PdfOrder) {
  return Boolean(order.operational_destination_details?.mercado_livre_pdf) || /^ML-ENV-\d+$/.test(order.order_number??'');
}
export function mercadoLivrePdfHash(order:PdfOrder):string|null {
  const value=(order.operational_destination_details?.mercado_livre_pdf as {document_sha256?:unknown}|undefined)?.document_sha256;
  return typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)?value:null;
}
export function selectMercadoLivreOrderPdf<T extends PdfDocument>(order:PdfOrder,documents:T[]):T|undefined {
  if(!isMercadoLivrePdfOrder(order))return undefined;
  const candidates=documents.filter(d=>d.document_type==='order_pdf'&&d.storage_bucket==='order-documents'&&Boolean(d.storage_path)&&d.mime_type==='application/pdf'&&Number(d.file_size)>0);
  const hash=mercadoLivrePdfHash(order);
  const exact=hash?candidates.find(d=>d.storage_path?.endsWith('-ml-pdf-'+hash+'.pdf')):undefined;
  // PDFs imported by the first version used a random path. An unambiguous
  // legacy candidate may be opened only after byte-level hash verification.
  return exact??(candidates.length===1?candidates[0]:undefined);
}
