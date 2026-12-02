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
// Literal labeled evidence only. Never infer that a sale or payment occurred.
const commercialLabels=new Map([
 ['razão social','Razão social'],['nome','Nome'],['empresa','Empresa'],['fornecedor','Fornecedor'],
 ['cliente','Cliente'],['endereço','Endereço'],['logradouro','Endereço'],['bairro','Bairro'],['uf','UF'],
 ['cep','CEP'],['cnpj','CNPJ'],['cpf','CPF'],['data','Data'],['emissão','Emissão'],['vencimento','Vencimento'],
 ['valor','Valor declarado'],['valor unitário','Valor unitário'],['preço unitário','Valor unitário'],
 ['valor total','Valor total'],['total','Valor total'],['subtotal','Subtotal'],['desconto','Desconto'],
 ['frete','Frete'],['quantidade','Quantidade declarada'],['qtd','Quantidade declarada'],
 ['condição de pagamento','Condição de pagamento'],['pedido','Pedido'],['orçamento','Orçamento']
]);
const cleanLabel=v=>v.normalize('NFC').trim().toLocaleLowerCase('pt-BR');
function commercialHints(text,page,confidence,source){
 const output=[];let line=0;
 for(const raw of text.split(/\r?\n/)){
  line++;const m=/^([^:]{1,45}):\s*(.{1,160})$/.exec(raw.trim());if(!m)continue;
  const key=cleanLabel(m[1]),label=commercialLabels.get(key),value=m[2].trim();
  if(!label||!value||/[\u0000-\u001f<>]/.test(value)||/senha|token|ignore|instruc|prompt/i.test(value))continue;
  if(key==='cpf'&&!/^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/.test(value))continue;
  if(key==='cnpj'&&!/^\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}$/.test(value))continue;
  if(key==='cep'&&!/^\d{5}-?\d{3}$/.test(value))continue;
  if(['valor','valor unitário','preço unitário','valor total','total','subtotal','desconto','frete'].includes(key)&&! /^(?:R\$\s*)?\d[\d., ]*(?:%)?$/.test(value))continue;
  if(['quantidade','qtd'].includes(key)&&!/^\d[\d., ]*(?:un(?:idades?)?|kg|g|cx|caixas?|pacotes?)?$/i.test(value))continue;
  output.push({label,value,source,page,line,confidence:source==='ocr'&&Number.isFinite(confidence)&&confidence>=0&&confidence<=100?confidence:null,confidenceScope:'page'});
 }
 return output;
}
// Payment receipts often have a title, an unlabeled header amount/date,
 // and alternating labels/values instead of colon-separated fields.
 const pixHeading=/^comprovante(?:\s+(?:bb|pix|de\s+pix|de\s+pagamento|de\s+transferência))?\s*$/i;
 const pixAction=/^pix\s+(?:enviado|recebido|realizado|efetuado)\s*$/i;
 const money=/^R\$\s*\d{1,3}(?:\.\d{3})*,\d{2}$|^R\$\s*\d+,\d{2}$/;
 const dateTime=/^\d{2}\/\d{2}\/\d{4}(?:\s+(?:às\s+)?\d{2}:\d{2}(?::\d{2})?)?$/i;
 const numberedLines=text=>text.split(/\r?\n/).map((v,i)=>({value:v.trim(),line:i+1})).filter(x=>x.value);
 const isPixReceipt=text=>{
  const lines=numberedLines(text);
  return lines.slice(0,4).some(x=>pixHeading.test(x.value))&&lines.some(x=>pixAction.test(x.value));
 };
 function pixReceiptHints(text,page,confidence,source){
  if(!isPixReceipt(text))return [];
  const rows=numberedLines(text),out=[];
  const add=(label,row)=>{if(row&&row.value.length<=160)out.push({label,value:row.value,source,page,line:row.line,confidence:source==='ocr'&&Number.isFinite(confidence)&&confidence>=0&&confidence<=100?confidence:null,confidenceScope:'page'})};
  const party=/^(?:recebedor|destinatário|beneficiário|pagador|remetente|ordenante|dados do (?:recebedor|pagador))\s*:?$/i;
  const firstParty=rows.findIndex(x=>party.test(x.value));
  const header=rows.slice(0,Math.min(8,firstParty<0?rows.length:firstParty));
  const unique=(list)=>new Set(list.map(x=>x.value)).size===1?list[0]:null;
  add('Valor declarado no comprovante',unique(header.filter(x=>money.test(x.value))));
  add('Data/hora declarada',unique(header.filter(x=>dateTime.test(x.value))));
  add('Descrição no comprovante',unique(header.filter(x=>pixAction.test(x.value))));
  // Only identify a party from an explicit section; do not expose bank identifiers
  // as commercial suggestions or confuse receiver with sender.
  let role=null,roleAt=-1;
  const known=/^(?:cpf|cnpj|cpf\/cnpj|agência|conta|instituição|tipo de conta|chave pix|identificador|id|valor|data|nome|banco)\s*:?$/i;
  const name=v=>v.length<=120&&/^[\p{L}][\p{L}\p{N} .,'&()/-]*$/u.test(v)&&!known.test(v)&&!party.test(v)&&!pixAction.test(v)&&!/senha|token|ignore|instruc|prompt|sistema/i.test(v);
  for(let i=0;i<rows.length;i++){
   const row=rows[i],next=rows[i+1];
   if(party.test(row.value)){
    role=/recebedor|destinatário|beneficiário/i.test(row.value)?'recebedor':'pagador';roleAt=i;
    if(next&&name(next.value))add(role==='recebedor'?'Recebedor declarado':'Pagador declarado',next);
    continue;
   }
   if(role&&i-roleAt<=3&&/^cnpj\s*:?$/i.test(row.value)&&next&&/^\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}$/.test(next.value))add('CNPJ do '+role,next);
  }
  return out;
 }
export function interpretDocumentPages(pages){
 const text=pages.map(p=>p.text).join('\n'),kinds=[];
 // Classification is a clue, not a verification or proof of transaction.
 for(const [kind,rx] of [
 ['Comprovante de pagamento',/comprovante\s+(?:de\s+)?(?:pagamento|pix|transferência)/i],
 ['Orçamento',/\borçamento\b/i],['Pedido',/\bpedido\s+(?:de\s+)?(?:compra|venda|n[º°o.]|\d)/i],
 ['Nota fiscal',/\b(?:nota fiscal|danfe)\b/i],['Boleto',/\bboleto\b/i],
 ['Cadastro',/\b(?:cartão\s+(?:de\s+)?cnpj|comprovante de inscrição|razão social)\b/i],
 ['Endereço',/\bcomprovante de (?:endereço|residência)\b/i]
 ])if(rx.test(text))kinds.push(kind);
 if(isPixReceipt(text)&&!kinds.includes('Comprovante de pagamento'))kinds.unshift('Comprovante de pagamento');
 return kinds.length===1?kinds[0]:kinds.length>1?'Possíveis tipos: '+kinds.join(' / '):'Tipo não identificado';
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
 const hints=[],textPages=[];let pages=0,pixels=0,chars=0,partial=false;
 const dispose=()=>{closed=true;worker?.terminate();raster?.close()};
 total.signal.addEventListener('abort',dispose,{once:true});
 const authorize=()=>bounded(total.signal,()=>ports.authorize({assetId:input.assetId,contactId:input.contactId,conversationId:input.conversationId,purpose:'ocr'},total.signal));
 try{
  if(!await authorize())throw cancelError();
  const file=await bounded(total.signal,()=>ports.readPrivate(input.assetId,'ocr',total.signal));
  if(!file||!(file.bytes instanceof Uint8Array)||file.bytes.length<1||file.bytes.length>OCR_LIMITS.bytes||!['application/pdf','image/png','image/jpeg'].includes(file.mime))throw Error('Formato ou tamanho incompatível.');
  bytes=file.bytes;
  if(!await authorize())throw cancelError();
  raster=await bounded(total.signal,async()=>{const resource=await ports.rasterize(bytes,file.mime,OCR_LIMITS,total.signal);if(closed||total.signal.aborted){resource.close();throw cancelError()}return resource});
  if(!Number.isSafeInteger(raster.pageCount)||raster.pageCount<1)throw Error('Páginas inválidas.');
  partial=raster.pageCount>OCR_LIMITS.pages;
  for(let index=1;index<=Math.min(raster.pageCount,OCR_LIMITS.pages);index++){
   if(index>1&&!await authorize())throw cancelError();
   const pageScope=scope(total.signal,OCR_LIMITS.pageMs);let page;
   try{
    let recognized='',confidence=null,source='pdf_text';
    if(file.mime==='application/pdf'&&typeof raster.text==='function'){
     recognized=await bounded(pageScope.signal,()=>raster.text(index,pageScope.signal));
     if(typeof recognized!=='string')throw Error('Texto PDF inválido.');
    }
    // A text layer is fast, but scant text is not enough for scanned pages.
    if((recognized.match(/[\p{L}\p{N}]/gu)||[]).length<20){
     source='ocr';
     if(!worker)worker=await bounded(total.signal,async()=>{const resource=await ports.createWorker(total.signal);if(closed||total.signal.aborted){resource.terminate();throw cancelError()}return resource});
     page=await bounded(pageScope.signal,async()=>{const resource=await raster.page(index,pageScope.signal);if(pageScope.signal.aborted){resource.close();throw cancelError()}return resource});
     const n=page.width*page.height;
     if(!Number.isSafeInteger(n)||!Number.isSafeInteger(page.width)||!Number.isSafeInteger(page.height)||page.width<1||page.height<1||n>OCR_LIMITS.pagePixels||pixels+n>OCR_LIMITS.totalPixels){partial=true;break}
     pixels+=n;
     const result=await bounded(pageScope.signal,()=>worker.recognize(page.image,pageScope.signal));
     if(typeof result?.text!=='string')throw Error('Resultado OCR inválido.');
     recognized=result.text;confidence=result.confidence;
    }
    pages++;
    const remaining=OCR_LIMITS.chars-chars;
    if(recognized.length>remaining){recognized=recognized.slice(0,remaining);partial=true}
    chars+=recognized.length;
    textPages.push({page:index,text:recognized,source,confidence:source==='ocr'&&Number.isFinite(confidence)&&confidence>=0&&confidence<=100?confidence:null});
    const old=ocrHints(recognized,index,confidence).map(h=>({...h,source}));
    const extra=[...commercialHints(recognized,index,confidence,source),...pixReceiptHints(recognized,index,confidence,source)];
    const unique=new Map([...old,...extra].map(h=>[h.label+'|'+h.line+'|'+h.value,h]));
    const extracted=[...unique.values()];
    if(!recognized.trim())partial=true;
    if(hints.length+extracted.length>OCR_LIMITS.hints)partial=true;
    hints.push(...extracted.slice(0,OCR_LIMITS.hints-hints.length));
    if(chars>=OCR_LIMITS.chars&&index<raster.pageCount){partial=true;break}
   }finally{page?.close();pageScope.close()}
  }
  if(!await authorize())throw cancelError();
  return {assetId:input.assetId,source:'ocr',pages,partial,hints,textPages,documentKind:interpretDocumentPages(textPages),authority:'consultivo_nao_homologado'};
 }finally{
  total.signal.removeEventListener('abort',dispose);dispose();bytes?.fill(0);total.close();
 }
}
