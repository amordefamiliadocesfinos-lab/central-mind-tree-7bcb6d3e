import type { CrmPrivateReviewScope } from './privateDocumentPilot';

export type CrmDocumentEvidenceField = {
  label: string; value: string; page: number; line: number; source: 'pdf_text' | 'ocr';
};
export type CrmDocumentEvidenceItem = {
 product:string; code?:string; unit?:string; quantity:string; unitPrice:string; lineTotal:string;
 page:number; row:number; endLine?:number; rowKind:'text'|'geometry'; source:'pdf_text';
};
export type CrmQuoteListRow = { description:string; unit:'UN'|'PC'; quantity:string; page:number; line:number; source:'ocr' };
export type CrmDocumentAssistantEvidence = CrmPrivateReviewScope & {
  origin?: 'private_asset'|'historical_reference';
  kind: string; operatorPurpose?: 'Lista para cotação'; referenceOnly?: boolean; quoteRows?: CrmQuoteListRow[]; fields: CrmDocumentEvidenceField[]; partial: boolean; items?: CrmDocumentEvidenceItem[]; itemsPartial?: boolean;
};
export type CrmDocumentEvidenceChange = (scope: CrmPrivateReviewScope, evidence: CrmDocumentAssistantEvidence | null) => void;
const uuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const safe = (s: unknown, max: number): s is string => typeof s === 'string' && s.length > 0 && s.length <= max && !/[\u0000-\u001f<>]/.test(s);
const allowed = new Set([
  'Valor declarado no comprovante','Total cobrado no cartão','Parcelamento declarado','Data/hora declarada','Descrição no comprovante','Recebedor declarado','Pagador declarado',
  'Valor declarado','Valor unitário','Valor total','Subtotal','Desconto','Frete','Quantidade declarada','Produto',
  'Pedido','Orçamento','Data','Emissão','Vencimento','Condição de pagamento','Fornecedor','Cliente','Empresa','Nome fantasia','Cidade','UF'
]);

const moneyPattern=/^(?:R\$\s*)?(?:\d{1,3}(?:\.\d{3})+|\d{1,9}),\d{2}$/;
const unitPricePattern=/^(?:R\$\s*)?(?:\d{1,3}(?:\.\d{3})+|\d{1,9}),\d{2,4}$/;
const quantityPattern=/^((?:\d{1,3}(?:\.\d{3})+|\d{1,9})(?:,\d{1,3})?)(?:\s+(un|und|unidades?|kg|g|cx|caixas?|pc|pct|pacotes?|mt|m|l|ml))?$/i;
const sensitive=/senha|token|ignore|instruc|prompt|(?:\d{3}\.\d{3}\.\d{3}-\d{2})|(?:\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})/i;
const cleanItemText=(s:unknown,max:number):s is string=>safe(s,max)&&!sensitive.test(s);
const units:Record<string,string>={un:'UN',und:'UN',unidade:'UN',unidades:'UN',kg:'KG',g:'G',cx:'CX',caixa:'CX',caixas:'CX',pc:'PC',pct:'PCT',pacote:'PCT',pacotes:'PCT',mt:'M',m:'M',l:'L',ml:'ML'};
const normalizeUnit=(s:string)=>Object.prototype.hasOwnProperty.call(units,s.toLowerCase())?units[s.toLowerCase()]:null;
// Literal rows only: require explicit three-column header and every nonempty row to match.
// No prices, catalog matches, corrections or cross-line associations.
export function extractCrmQuoteRows(pages:unknown):CrmQuoteListRow[]{
 if(!Array.isArray(pages)||pages.length!==1)return [];
 const p=pages[0];if(!p||p.source!=='ocr'||p.page!==1||typeof p.text!=='string'||p.text.length>20000)return [];
 const lines=p.text.split(/\r?\n/);const first=lines.findIndex(l=>l.trim());
 if(first<0||!/^descri[cç][aã]o\s+un\s+quantidade$/i.test(lines[first].trim()))return [];
 const rows:CrmQuoteListRow[]=[];
 for(let i=first+1;i<lines.length;i++){
  const line=lines[i].trim();if(!line)continue;
  const m=/^(.+?)\s+(UN|PC)\s+((?:\d{1,3}(?:\.\d{3})+|\d{1,9})(?:,\d{1,3})?)$/i.exec(line);
  if(!m||rows.length>=30||!cleanItemText(m[1],160)||!/\p{L}/u.test(m[1])||/R\$|https?:|@|\b(?:cpf|cnpj|pix|conta|ag[eê]ncia|total|subtotal|frete|desconto|pagamento)\b|\d{7,}/i.test(m[1])||Number(m[3].replace(/\./g,'').replace(',','.'))<=0)return [];
  rows.push({description:m[1],unit:m[2].toUpperCase() as 'UN'|'PC',quantity:m[3],page:1,line:i+1,source:'ocr'});
 }
 return rows;
}
function projectItem(v:unknown):CrmDocumentEvidenceItem|null{
 if(!v||typeof v!=='object')return null;
 const x=v as Record<string,unknown>;
 if(!cleanItemText(x.product,160)||!/\p{L}/u.test(x.product)||!safe(x.quantity,32)||!safe(x.unitPrice,32)||!safe(x.lineTotal,32)||!unitPricePattern.test(x.unitPrice)||!moneyPattern.test(x.lineTotal)||x.source!=='pdf_text')return null;
 const q=quantityPattern.exec(x.quantity);
 if(!q)return null;
 const embedded=q[2]?normalizeUnit(q[2]):null;
 const explicit=typeof x.unit==='string'?normalizeUnit(x.unit):null;
 if((x.unit!==undefined&&!explicit)||(embedded&&explicit&&embedded!==explicit))return null;
 if(typeof x.page!=='number'||!Number.isSafeInteger(x.page)||x.page<1||x.page>10||typeof x.row!=='number'||!Number.isSafeInteger(x.row)||x.row<1||x.row>20000)return null;
 const rowKind=x.rowKind==='text'?'text':'geometry';
 if(x.rowKind!==undefined&&x.rowKind!=='text'&&x.rowKind!=='geometry')return null;
 if(rowKind==='text'&&(typeof x.endLine!=='number'||!Number.isSafeInteger(x.endLine)||x.endLine<x.row||x.endLine>20000))return null;
 const code=cleanItemText(x.code,32)&&/^[A-Za-z0-9][A-Za-z0-9._/-]{0,31}$/.test(x.code)&&! /^\d{11}$|^\d{14}$/.test(x.code)?x.code:undefined;
 return {product:x.product,quantity:q[1],unit:explicit??embedded??undefined,code,unitPrice:x.unitPrice,lineTotal:x.lineTotal,page:x.page,row:x.row,rowKind,source:'pdf_text',...(rowKind==='text'?{endLine:x.endLine as number}:{})};
}
const toCents=(s:string)=>moneyPattern.test(s)?Number(s.replace(/R\$\s*|\./g,'').replace(',','')):null;
const toMilli=(s:string)=>{const [a,b='']=s.replace(/\./g,'').split(',');return Number(a)*1000+Number(b.padEnd(3,'0'))};
export function summarizeCrmDocumentItems(e:CrmDocumentAssistantEvidence){
 const items=e.items??[];
 const quantities:Record<string,number>={};
 for(const i of items){const key=i.unit??'sem unidade';quantities[key]=(quantities[key]??0)+toMilli(i.quantity)}
 const declared=[...new Set(e.fields.filter(f=>f.label==='Valor total').map(f=>toCents(f.value)).filter((x):x is number=>x!==null))];
 const sum=items.reduce((n,i)=>n+(toCents(i.lineTotal)??0),0);
 const complete=items.length>0&&!e.partial&&!e.itemsPartial;
 const total=declared.length===1?declared[0]:null;
 return {count:items.length,quantities:Object.entries(quantities).map(([unit,milli])=>({unit,quantity:milli/1000})),sumCents:sum,declaredCents:total,differenceCents:complete&&total!==null?total-sum:null,complete,ambiguousTotal:declared.length>1};
}
// IMG03.2: organize only already-projected evidence. A field list is not an
// item table; never pair a product with a quantity by order or proximity.
const commercialSections=[
 {id:'reference',title:'Identificação documental',labels:['Pedido','Orçamento']},
 {id:'parties',title:'Partes e identificação comercial',labels:['Fornecedor','Cliente','Empresa','Nome fantasia','Cidade','UF','Recebedor declarado','Pagador declarado']},
 {id:'dates',title:'Datas declaradas',labels:['Data','Emissão','Vencimento','Data/hora declarada']},
 {id:'amounts',title:'Valores e condições declarados',labels:['Valor declarado no comprovante','Total cobrado no cartão','Parcelamento declarado','Descrição no comprovante','Valor declarado','Valor total','Subtotal','Desconto','Frete','Condição de pagamento']},
 {id:'unlinked',title:'Campos avulsos de itens',labels:['Produto','Quantidade declarada','Valor unitário']},
 {id:'other',title:'Outros campos conferidos',labels:[]}
] as const;
const singleReferenceLabels=new Set(['Pedido','Orçamento','Valor declarado no comprovante','Total cobrado no cartão','Parcelamento declarado','Data/hora declarada','Valor total','Subtotal','Emissão','Vencimento']);
export function structureCrmDocumentFields(e:CrmDocumentAssistantEvidence){
 const buckets=new Map<string,CrmDocumentEvidenceField[]>();
 for(const f of e.fields){
  const id=commercialSections.find(s=>(s.labels as readonly string[]).includes(f.label))?.id??'other';
  const list=buckets.get(id)??[];list.push(f);buckets.set(id,list);
 }
 return commercialSections.flatMap(section=>{
  const fields=buckets.get(section.id);if(!fields?.length)return [];
  const groups=new Map<string,CrmDocumentEvidenceField[]>();
  for(const f of fields){const list=groups.get(f.label)??[];list.push(f);groups.set(f.label,list)}
  return [{id:section.id,title:section.title,fields:[...groups].map(([label,occurrences])=>({
   label,occurrences,distinctLiteralValues:singleReferenceLabels.has(label)&&new Set(occurrences.map(f=>f.value)).size>1
  }))}];
 });
}
export type CrmDocumentContextMessage={id:string;conversation_id:string;sender:string;content:string;created_at:string;message_type:string;delivery_status?:string|null};
export function describeCrmDocumentContext(e:CrmDocumentAssistantEvidence,contactType:string|null|undefined,messages:CrmDocumentContextMessage[]){
 const role=contactType==='fornecedor'?'Fornecedor':contactType==='cliente'?'Cliente':contactType==='ambos'?'Cliente e fornecedor':'Relação comercial não definida';
 const anchor=messages.find(m=>m.id===e.messageId&&m.conversation_id===e.conversationId);
 const at=anchor?Date.parse(anchor.created_at):NaN;
 // Conversation signals are local and bounded, not proof that a message refers to this specific order.
 const candidates=Number.isFinite(at)?messages.filter(m=>m.conversation_id===e.conversationId&&m.id!==e.messageId&&['customer','agent'].includes(m.sender)&&m.message_type==='text'&&uuid(m.id)&&typeof m.content==='string'&&m.content.length<=2000&&Math.abs(Date.parse(m.created_at)-at)<=48*3600*1000&&(m.sender!=='agent'||['sent','delivered','read'].includes(m.delivery_status??''))).slice(-80):[];
 const payment=candidates.filter(m=>{const t=m.content.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();return /\b(?:pagar|pagamento|parcelar|parcelamento)\b/.test(t)&&/\b(?:link|parcelas?|[2-9]\s*(?:x|vezes)|duas vezes)\b/.test(t)});
 const signal=payment[payment.length-1];
 return {role,anchorAvailable:!!anchor,paymentDiscussion:signal?{messageId:signal.id,createdAt:signal.created_at,sender:signal.sender}:null,
 orientation:contactType==='fornecedor'?'Conferir a aquisição, o pedido e a movimentação financeira oficial antes de registrar o desfecho.':contactType==='cliente'?'Conferir o pedido, disponibilidade e condição de pagamento antes de registrar o desfecho.':describeCrmDocumentNextStep(e)};
}

/** Only consultive, minimal facts from a document explicitly reviewed in this session.
 * No bank/account identifiers, raw document text, fiscal IDs or writes cross this boundary. */
export function projectCrmDocumentEvidence(scope: CrmPrivateReviewScope, result: unknown, origin: 'private_asset'|'historical_reference'='private_asset'): CrmDocumentAssistantEvidence | null {
  if (![scope.contactId, scope.conversationId, scope.messageId].every(uuid) || !result || typeof result !== 'object') return null;
  const r = result as Record<string, unknown>;
  if (r.authority !== 'consultivo_nao_homologado' || !safe(r.documentKind, 200) || !Array.isArray(r.hints)) return null;
  const fields: CrmDocumentEvidenceField[] = [];
  for (const v of r.hints.slice(0,30)) {
    if (!v || typeof v !== 'object' || !allowed.has(v.label) || !safe(v.value,160) ||
      !Number.isSafeInteger(v.page) || v.page < 1 || v.page > 10 || !Number.isSafeInteger(v.line) || v.line < 1 ||
      !['pdf_text','ocr'].includes(v.source)) continue;
    fields.push({label:v.label,value:v.value,page:v.page,line:v.line,source:v.source});
  }
  const rawItems=Array.isArray(r.documentItems)?r.documentItems:[];
  const items=rawItems.slice(0,30).map(projectItem).filter((x):x is CrmDocumentEvidenceItem=>x!==null);
  const quality = r.imageQuality as {status?:unknown;confidence?:unknown;paymentSummary?:unknown}|undefined;
  const operatorPurpose = r.documentKind==='Tipo não identificado' && r.operatorPurpose==='Lista para cotação' && r.hints.length===0 && rawItems.length===0 ? 'Lista para cotação' as const : undefined;
  const referenceOnly = !fields.length&&!items.length && (['Pedido','Orçamento'].includes(r.documentKind)||operatorPurpose!==undefined) && quality?.status==='text_without_fields' && typeof quality.confidence==='number' && quality.confidence>=60 && quality.confidence<=100 && !quality.paymentSummary;
  if (!fields.length&&!items.length&&!referenceOnly) return null;
  const quoteRows=referenceOnly&&operatorPurpose&&r.partial!==true?extractCrmQuoteRows(r.textPages):[];
  return {contactId:scope.contactId,conversationId:scope.conversationId,messageId:scope.messageId,origin,kind:r.documentKind,operatorPurpose:referenceOnly?operatorPurpose:undefined,quoteRows:quoteRows.length?quoteRows:undefined,referenceOnly:referenceOnly||undefined,fields,partial:referenceOnly||r.partial===true,items,itemsPartial:r.itemsPartial===true||rawItems.length!==items.length};
}
export function sameCrmDocumentScope(a: CrmPrivateReviewScope | null | undefined, b: CrmPrivateReviewScope) {
  return !!a && a.contactId===b.contactId && a.conversationId===b.conversationId && a.messageId===b.messageId;
}
export function describeCrmDocumentNextStep(e: CrmDocumentAssistantEvidence) {
  if(e.operatorPurpose==='Lista para cotação') return 'Consultar a lista original e conferir descrições e quantidades para preparar a cotação. Não representa orçamento emitido nem pedido confirmado.';
  if(e.kind==='Comprovante de pagamento'&&e.fields.some(f=>f.label==='Total cobrado no cartão')) return 'Conferir o total cobrado, o valor comercial e a liquidação separadamente. O parcelamento declarado não comprova recebimento na conta.';
  if(e.kind==='Comprovante de pagamento') return 'Conferir valor, recebedor e data com o pedido e a movimentação financeira oficial. O documento não confirma quitação.';
  if(e.kind==='Orçamento') return 'Conferir itens, quantidades, valores e condições com o fornecedor ou cliente antes de decidir.';
  if(e.kind==='Pedido') return 'Conferir itens, quantidades, preços e disponibilidade com o pedido oficial antes de registrar.';
  return 'Conferir as informações documentais com a conversa e o cadastro, sem presumir titularidade ou fato comercial.';
}

/** R06: referência consultiva no formulário de venda, sem preencher pedido.
 * Campos OCR avulsos continuam avulsos; não associar por posição. */
export function getCrmSaleDocumentReference(e:CrmDocumentAssistantEvidence|null|undefined,contactId:string,conversationId:string|null|undefined){
 if(!e||!conversationId||e.contactId!==contactId||e.conversationId!==conversationId||(!['Pedido','Orçamento'].includes(e.kind)&&!(e.kind==='Tipo não identificado'&&e.referenceOnly&&e.operatorPurpose==='Lista para cotação'&&!e.fields.length&&!e.items?.length)))return null;
 const sections=structureCrmDocumentFields(e).filter(section=>['reference','amounts','unlinked'].includes(section.id));
 const items=e.items??[];
 if(!sections.length&&!items.length&&!e.referenceOnly)return null;
 return {kind:e.kind,operatorPurpose:e.operatorPurpose,quoteRows:e.quoteRows??[],origin:e.origin,messageId:e.messageId,referenceOnly:e.referenceOnly===true,sections,items,partial:e.partial||Boolean(e.itemsPartial)};
}


/** Reviewed receipt is a reference, not a payment confirmation. Never derive
 * settlement date/account or commercial price from the document. */
export function getCrmSaleReceiptReference(e:CrmDocumentAssistantEvidence|null|undefined,contactId:string,conversationId:string|null|undefined){
 if(!e||!conversationId||e.contactId!==contactId||e.conversationId!==conversationId||e.kind!=='Comprovante de pagamento'||e.partial)return null;
 const unique=(labels:string[])=>{
  const fields=e.fields.filter(f=>labels.includes(f.label));
  return new Set(fields.map(f=>f.value)).size===1?fields[0]:null;
 };
 const amount=unique(['Valor declarado no comprovante','Total cobrado no cartão']);
 const date=unique(['Data/hora declarada']);
 const description=unique(['Descrição no comprovante']);
 const installments=unique(['Parcelamento declarado']);
 const method=amount?.label==='Total cobrado no cartão'?'cartao':description&&/^pix\s+(?:enviado|recebido|realizado|efetuado)$/i.test(description.value)?'pix':null;
 return {messageId:e.messageId,origin:e.origin,amount,date,description,installments,method:method as 'cartao'|'pix'|null};
}
