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

// IMG03.1: narrowly scoped image layout, not proof of payment. Explicit heading and
// one unambiguous, literal value and date are required; no bank identifiers or inferred fields.
function imagePaymentSummary(text,page,confidence){
 const rows=numberedLines(text);
 const canon=v=>cleanLabel(v).replace(/\s+/g,' ');
 const headings=rows.filter(x=>/^resumo d[eo] pagamento$/.test(canon(x.value)));
 // The observed receipt has six nonempty preamble lines. Extend only the
 // card-specific layout to this bounded window; retain the original generic gate.
 const headingIndex=rows.findIndex(x=>/^resumo d[eo] pagamento$/.test(canon(x.value)));
 if(headingIndex<0||headingIndex>=7)return null;
 const lateHeading=headingIndex>=4;
 let cardAmountAfterHeading=false,cardDateAfterHeading=false,cardInstallments=null;
 const entries={amount:[],date:[]};
 const labelType=v=>/^(?:valor(?: do pagamento| pago| total)?|total)$/.test(v)?'amount':/^(?:data(?: e hora|\/hora| do pagamento)?)$/.test(v)?'date':null;
 for(let i=0;i<rows.length;i++){
  const row=rows[i];
  // Card receipt layout: explicit installment count, amount and literal total on the same line.
  // A malformed or conflicting occurrence counts as a candidate and prevents fallback.
  if(/^pagamento(?:\s|:|$)/i.test(row.value)){
   const m=/^pagamento\s+([1-9]\d?)x\s+(R\$\s*(?:\d{1,3}(?:\.\d{3})+|\d{1,9}),\d{2})\s+\((R\$\s*(?:\d{1,3}(?:\.\d{3})+|\d{1,9}),\d{2})\)$/i.exec(row.value);
   const cents=v=>Number(v.replace(/R\$\s*|\./g,'').replace(',',''));
   const count=m?Number(m[1]):0, installment=m?cents(m[2]):0, total=m?cents(m[3]):0;
   // Both amounts must be literal. Only tolerate cent allocation rounding;
   // never substitute the installment or computed amount for the stated total.
   const valid=m&&count<=48&&installment>0&&total>0&&Number.isSafeInteger(total)&&Number.isSafeInteger(count*installment)&&Math.abs(count*installment-total)<=Math.floor(count/2);
   entries.amount.push(valid?{value:m[3],line:row.line}:null);
   if(valid&&i>headingIndex){
    cardAmountAfterHeading=true;
    if(count>1)cardInstallments={value:m[1]+'x',line:row.line};
   }
   continue;
  }
  if(/^data\s+de\s+pagamento(?:\s|:|$)/i.test(row.value)){
   const m=/^data\s+de\s+pagamento\s+(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2})$/i.exec(row.value);
   entries.date.push(m?{value:m[1],line:row.line}:null);
   if(m&&i>headingIndex)cardDateAfterHeading=true;
   continue;
  }
  const m=/^([^:]{1,45})(?::\s*(.*))?$/.exec(row.value);
  if(!m)continue;
  const key=labelType(canon(m[1]));
  if(!key)continue;
  // A label may be on its own line or explicitly followed by a colon.
  // Retain the physical value line; never search ahead for a plausible number.
  const value=m[2]?.trim()?{value:m[2].trim(),line:row.line}:rows[i+1];
  entries[key].push(value??null);
 }
 const validDate=v=>{
  const m=/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(?:às\s+)?(\d{2}):(\d{2})(?::(\d{2}))?)?$/i.exec(v);
  if(!m)return false;
  const [,d,mo,y,h='0',mi='0',sec='0']=m;
  const year=Number(y),month=Number(mo),day=Number(d);
  const leap=year%4===0&&(year%100!==0||year%400===0);
  const days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
  return year>=1900&&month>=1&&month<=12&&day>=1&&day<=days[month-1]&&Number(h)<24&&Number(mi)<60&&Number(sec)<60;
 };
 const amount=entries.amount.length===1?entries.amount[0]:null,date=entries.date.length===1?entries.date[0]:null;
 const valid=headings.length===1&&(!lateHeading||(cardAmountAfterHeading&&cardDateAfterHeading&&amount&&date&&amount.line<date.line))&&amount&&date&&/^R\$\s*(?:\d{1,3}(?:\.\d{3})+|\d{1,9}),\d{2}$/.test(amount.value)&&validDate(date.value);
 if(!valid)return {hints:[],status:'ambiguous_or_incomplete'};
 const add=(label,row)=>({label,value:row.value,source:'ocr',page,line:row.line,confidence:Number.isFinite(confidence)&&confidence>=0&&confidence<=100?confidence:null,confidenceScope:'page'});
 return {hints:[add(cardInstallments?'Total cobrado no cartão':'Valor declarado no comprovante',amount),add('Data/hora declarada',date),...(cardInstallments?[add('Parcelamento declarado',cardInstallments)]:[])],status:'review'};
}

// Explicit four-column text PDF tables only. Geometric row number is not a text line.
const itemCanonical=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim().replace(/[.\s]+/g,' ');
const itemHeaders=[new Set(['produto','descricao','descricao do produto','item']),new Set(['qtd','qtde','quantidade']),new Set(['valor unitario','preco unitario','vl unitario','unitario']),new Set(['valor total','preco total','vl total','total'])];
const itemMoney=/^(?:R\$\s*)?(?:\d{1,3}(?:\.\d{3})+|\d{1,9}),\d{2}$/;
const itemQuantity=/^(?:\d{1,3}(?:\.\d{3})+|\d{1,9})(?:,\d{1,3})?(?:\s+(?:un|und|kg|g|cx|pc|pct))?$/i;
const itemForbidden=/[\u0000-\u001f<>]|senha|token|ignore|prompt|instruc/i;
export function extractExplicitPdfItems(items,page=1){
 if(!Array.isArray(items)||items.length>5000||!Number.isSafeInteger(page)||page<1||page>10)return {items:[],partial:true};
 const points=[];
 for(const v of items){
  if(typeof v?.str!=='string'||!v.str.trim())continue;
  const [a,b,c,d,x,y]=v.transform??[];
  if(![a,b,c,d,x,y,v.width].every(Number.isFinite)||Math.abs(b)>0.01||Math.abs(c)>0.01||a<=0||d<=0||v.width<0||v.str.length>200||itemForbidden.test(v.str))return {items:[],partial:true};
  points.push({text:v.str.trim(),x,y,end:x+v.width});
 }
 points.sort((a,b)=>b.y-a.y||a.x-b.x);
 const rows=[];
 for(const p of points){const row=rows.at(-1);if(row&&Math.abs(row.y-p.y)<=2)row.cells.push(p);else rows.push({y:p.y,cells:[p]});}
 for(const row of rows)row.cells.sort((a,b)=>a.x-b.x);
 const matches=rows.map((row,index)=>({row,index})).filter(({row})=>row.cells.length===4&&row.cells.every((c,i)=>itemHeaders[i].has(itemCanonical(c.text))));
 if(matches.length!==1)return {items:[],partial:matches.length>1};
 const {row:header,index}=matches[0],starts=header.cells.map(c=>c.x);
 if(starts.some((x,i)=>i>0&&x-starts[i-1]<15)||header.cells.some((c,i)=>i<3&&c.end>starts[i+1]+1))return {items:[],partial:true};
 const out=[];let partial=false;
 for(let i=index+1;i<rows.length;i++){
  const row=rows[i],lead=itemCanonical(row.cells[0]?.text??'');
  if(/^(?:subtotal|total|valor total|frete|desconto)(?:\b|:)/.test(lead))break;
  const cells=[[],[],[],[]];let invalid=false;
  for(const p of row.cells){let col=-1;for(let j=0;j<4;j++)if(p.x>=starts[j]-2)col=j;if(col<0||(col<3&&p.end>starts[col+1]+1)){invalid=true;break;}cells[col].push(p);}
  if(invalid||cells.some(c=>!c.length)){partial=true;break;}
  const vals=cells.map(c=>c.map(p=>p.text).join(' '));
  if(vals[0].length>160||!/[\p{L}]/u.test(vals[0])||!itemQuantity.test(vals[1])||!itemMoney.test(vals[2])||!itemMoney.test(vals[3])){partial=true;break;}
  if(out.length>=30){partial=true;break;}
  out.push({product:vals[0],quantity:vals[1],unitPrice:vals[2],lineTotal:vals[3],source:'pdf_text',page,row:i+1});
 }
 return {items:out,partial};
}


// Numbered sales-order layout, anchored to an explicit section and column labels.
// Preserve declared values; do not infer missing fields or recalculate prices.
export function extractNumberedOrderItems(text,page=1){
 const none={items:[],partial:false,matched:false};
 if(typeof text!=='string'||text.length>OCR_LIMITS.chars||!Number.isSafeInteger(page)||page<1||page>10)return none;
 const rows=text.split(/\r?\n/).map((value,i)=>({value:value.trim(),line:i+1})).filter(x=>x.value);
 const canon=s=>itemCanonical(s).replace(/\s*\/\s*/g,'/').trim();
 const section=rows.map((x,i)=>({x,i})).filter(({x})=>canon(x.value)==='itens do pedido de venda');
 if(!section.length)return none;
 const fail={items:[],partial:true,matched:true};
 if(section.length!==1)return fail;
 const start=section[0].i+1;
 let cursor=start,header='';
 const headerPattern=/^descricao do produto\/servico codigo un qtd valor unitario valor total$/;
 for(;cursor<Math.min(rows.length,start+10);cursor++){
  header=canon(header+' '+rows[cursor].value);
  if(headerPattern.test(header)){cursor++;break;}
 }
 if(!headerPattern.test(header))return fail;
 const suffix=/^(.+?)\s+([A-Za-z0-9][A-Za-z0-9._/-]{2,31})\s+(UN|UND|PCT|PC|CX|KG|G|MT|M|L|ML)\s+((?:\d{1,3}(?:\.\d{3})+|\d{1,9})(?:,\d{1,3})?)\s+((?:R\$\s*)?(?:\d{1,3}(?:\.\d{3})+|\d{1,9}),\d{2,4})\s+((?:R\$\s*)?(?:\d{1,3}(?:\.\d{3})+|\d{1,9}),\d{2})$/i;
 const footer=s=>/^(?:n[º°o]?\s*de itens|numero de itens|soma das qtdes|total de produtos|total do pedido|observacoes)\b/.test(canon(s));
 const out=[];let ordinal=1,stopped=false;
 for(;cursor<rows.length&&out.length<30;){
  const first=rows[cursor];
  if(footer(first.value)){stopped=true;break;}
  const marker=/^(\d{1,2})(?:\s+(.+))?$/.exec(first.value);
  if(!marker||Number(marker[1])!==ordinal)return {...fail,items:out};
  let value=marker[2]??'',matched=null,end=first.line;
  cursor++;
  for(let count=0;count<8;count++){
   matched=suffix.exec(value.trim());
   if(matched)break;
   if(cursor>=rows.length||value.length>400||footer(rows[cursor].value))break;
   if(/^\d{1,2}(?:\s+\p{L}|$)/u.test(rows[cursor].value))break;
   end=rows[cursor].line;value+=' '+rows[cursor++].value;
  }
  if(!matched||matched[1].length>160||!/[\p{L}]/u.test(matched[1])||itemForbidden.test(matched[1]))return {...fail,items:out};
  out.push({product:matched[1],code:matched[2],unit:matched[3],quantity:matched[4],unitPrice:matched[5],lineTotal:matched[6],source:'pdf_text',page,row:first.line,endLine:end,rowKind:'text'});
  ordinal++;
 }
 if(!stopped&&cursor<rows.length&&footer(rows[cursor].value))stopped=true;
 return {items:out,partial:!stopped||out.length===0,matched:true};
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
// Image-only consultive triage; page confidence is an engine estimate, not field accuracy.
 // The provisional 60/100 threshold withholds suggestions, never declares a photo or verifies a document.
 const IMAGE_CONFIDENCE_MIN=60;
 function assessImageReading(text,confidence,hintCount,page){
  const score=Number.isFinite(confidence)&&confidence>=0&&confidence<=100?confidence:null;
  const characters=(text.match(/[\p{L}\p{N}]/gu)||[]).length;
  const status=!characters?'no_text':score===null||score<IMAGE_CONFIDENCE_MIN?'uncertain':hintCount?'review_fields':'text_without_fields';
  const contrast=Number.isFinite(page?.sampledToneRange)&&page.sampledToneRange>=0&&page.sampledToneRange<=255?page.sampledToneRange:null;
  return {status,confidence:score,width:page.width,height:page.height,sampledToneRange:contrast,withheld:status==='uncertain'?hintCount:0};
 }
 export async function reviewPrivateOcr(input,config,ports,outerSignal){
 if((config?.labOnly!==true&&config?.pilotOnly!==true)||config?.enabled!==true||!input?.confirmed||!uuid(input.assetId)||!uuid(input.conversationId)||!uuid(input.contactId))throw cancelError();
 const total=scope(outerSignal,OCR_LIMITS.totalMs);let bytes,worker,raster,closed=false;
 const hints=[],textPages=[],documentItems=[];let imageQuality=null,imageSummary=null,pages=0,pixels=0,chars=0,partial=false,itemsPartial=false;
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
    let recognized='',confidence=null,source='pdf_text',table=null;
    if(file.mime==='application/pdf'&&typeof raster.textWithItems==='function'){
     const extracted=await bounded(pageScope.signal,()=>raster.textWithItems(index,pageScope.signal));
     recognized=extracted?.text;table=extracted?.table;
     if(typeof recognized!=='string')throw Error('Texto PDF inválido.');
    }else if(file.mime==='application/pdf'&&typeof raster.text==='function'){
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
    if(source==='pdf_text'){
     const numbered=extractNumberedOrderItems(recognized,index);
     if(numbered.matched)table=numbered;
    }
    if(source==='pdf_text'&&table&&Array.isArray(table.items)){
     const remainingItems=30-documentItems.length;
     if(table.partial===true||table.items.length>remainingItems)itemsPartial=true;
     documentItems.push(...table.items.slice(0,remainingItems));
    }
    pages++;
    const remaining=OCR_LIMITS.chars-chars;
    if(recognized.length>remaining){recognized=recognized.slice(0,remaining);partial=true}
    chars+=recognized.length;
    textPages.push({page:index,text:recognized,source,confidence:source==='ocr'&&Number.isFinite(confidence)&&confidence>=0&&confidence<=100?confidence:null});
    const old=ocrHints(recognized,index,confidence).map(h=>({...h,source}));
    const extra=[...commercialHints(recognized,index,confidence,source),...pixReceiptHints(recognized,index,confidence,source)];
    const unique=new Map([...old,...extra].map(h=>[h.label+'|'+h.line+'|'+h.value,h]));
    let extracted=[...unique.values()];
    if(file.mime==='image/png'||file.mime==='image/jpeg'){
     imageSummary=imagePaymentSummary(recognized,index,confidence);
     // Do not let generic hints bypass an ambiguous payment summary.
     if(imageSummary)extracted=imageSummary.hints;
     imageQuality=assessImageReading(recognized,confidence,extracted.length,page);
     if(imageSummary)imageQuality.paymentSummary=imageSummary.status;
     if(imageQuality.status==='uncertain'||imageQuality.status==='no_text')extracted=[];
    }
    if(!recognized.trim())partial=true;
    if(hints.length+extracted.length>OCR_LIMITS.hints)partial=true;
    hints.push(...extracted.slice(0,OCR_LIMITS.hints-hints.length));
    if(chars>=OCR_LIMITS.chars&&index<raster.pageCount){partial=true;break}
   }finally{page?.close();pageScope.close()}
  }
  if(!await authorize())throw cancelError();
  return {assetId:input.assetId,source:'ocr',pages,partial,hints,textPages,documentItems,itemsPartial:itemsPartial||partial,documentKind:imageQuality&&['uncertain','no_text'].includes(imageQuality.status)?'Tipo não identificado':imageSummary?(imageSummary.status==='review'?'Comprovante de pagamento':'Tipo não identificado'):interpretDocumentPages(textPages),...(imageQuality?{imageQuality}:{}),authority:'consultivo_nao_homologado'};
 }finally{
  total.signal.removeEventListener('abort',dispose);dispose();bytes?.fill(0);total.close();
 }
}
