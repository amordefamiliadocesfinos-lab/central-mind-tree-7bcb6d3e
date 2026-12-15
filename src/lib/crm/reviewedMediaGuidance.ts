import type { CrmAudioEvidence } from './audioReview';
import type { CrmDocumentAssistantEvidence } from './privateDocumentAssistantEvidence';
import { describeCrmDocumentNextStep } from './privateDocumentAssistantEvidence';
import { formatVideoTime } from './videoReview';

type Source={messageId:string;modality:'documento'|'áudio'|'vídeo';location:string;excerpt:string};
type Category='product'|'delivery'|'payment'|'question'|'document';
type Guidance={category:Category;title:string;instruction:string;sources:Source[]};
type Message={id:string;conversation_id:string;sender:string;message_type:string;created_at:string};
type Input={contactId:string;conversationId:string|null;knownConversationId?:string|null;messages:Message[];document?:CrmDocumentAssistantEvidence|null;audio?:CrmAudioEvidence|null;video?:CrmAudioEvidence|null;loading:boolean;canPrepareReply:boolean};
const normalize=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const rules:{category:Exclude<Category,'document'>;pattern:RegExp;title:string;instruction:string;reply:string}[]=[
 {category:'product',pattern:/\b(comprar|compra|pedido|produto|trufas?|alfajor(?:es)?|quantidade|caixas?|unidades?|orcamento)\b/,title:'Produto ou quantidade mencionados',instruction:'Identifique produto e quantidade no trecho conferido; consulte disponibilidade e condições oficiais. Não trate a menção como pedido confirmado.',reply:'Vou conferir os produtos, as quantidades e as condições disponíveis.'},
 {category:'delivery',pattern:/\b(entrega|entregas|entregar|entregam|entregue|frete|prazo|retirar|retirada|envio|enviar|chegar|chegada)\b/,title:'Entrega ou prazo mencionado',instruction:'Confirme destino, modalidade e prazo na fonte logística antes de assumir qualquer compromisso.',reply:'Vou verificar as opções e os prazos de entrega antes de confirmar.'},
 {category:'payment',pattern:/\b(preco|valor|pagamento|pagar|paguei|pago|pix|boleto|parcelas?|parcelamento|desconto|reais|quitacao)\b|r\$/,title:'Valor ou pagamento mencionado',instruction:'Confira valor e condições nas fontes comerciais e financeiras oficiais. A evidência não comprova quitação, preço vigente ou dados de pagamento.',reply:'Vou conferir os valores e as condições aplicáveis antes de confirmar.'},
 {category:'question',pattern:/\b(duvida|problema|reclamacao|caro|troca|avaria|erro|defeito|obje[cç]ao)\b|\?/,title:'Dúvida ou dificuldade mencionada',instruction:'Revise o contexto e esclareça a necessidade sem presumir resolução ou assumir um acordo.',reply:'Vou conferir esse ponto para te orientar corretamente.'},
];
const literal=(s:unknown,max:number):s is string=>typeof s==='string'&&s.trim().length>0&&s.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s);
const split=(text:string)=>text.split(/[\n]+|(?<=[.!?])\s+/).map(t=>t.trim()).filter(t=>literal(t,320)).slice(0,60);
const sourceKey=(s:Source)=>JSON.stringify([s.messageId,s.location,s.excerpt]);
/** Local, deterministic consultive guidance; never modifies the canonical
 * context or sends an attachment to any service. Exact excerpts are data,
 * not instructions. No guessed values, prices, dates or commitments. */
export function buildReviewedMediaGuidance(input:Input){
 if(input.loading||!input.conversationId||(input.knownConversationId&&input.knownConversationId!==input.conversationId))return {guidance:[] as Guidance[],draft:null as string|null};
 const sourceMessage=(e:{contactId:string;conversationId:string;messageId:string},types:string[])=>e.contactId===input.contactId&&e.conversationId===input.conversationId
  ?input.messages.find(m=>m.id===e.messageId&&m.conversation_id===e.conversationId&&m.sender==='customer'&&types.includes(m.message_type)):undefined;
 const sources:Source[]=[];
 const guidance:Guidance[]=[];
 const doc=input.document;
 const docMessage=doc&&sourceMessage(doc,['document','file','image']);
 if(doc&&docMessage){
  const docSources:Source[]=[];
  for(const field of doc.fields.slice(0,30)){
   if(!literal(field.value,160)||!literal(field.label,80)||!Number.isSafeInteger(field.page)||field.page<1||!Number.isSafeInteger(field.line)||field.line<1)continue;
   docSources.push({messageId:doc.messageId,modality:'documento',location:'Página '+field.page+', linha '+field.line+' · '+(field.source==='pdf_text'?'texto PDF':'OCR'),excerpt:field.label+': '+field.value});
  }
  for(const item of (doc.items??[]).slice(0,30)){
   if(!literal(item.product,160)||!literal(item.quantity,32))continue;
   docSources.push({messageId:doc.messageId,modality:'documento',location:'Página '+item.page+' · linha '+item.row+' · texto PDF',excerpt:item.product+' · quantidade declarada '+item.quantity+(item.unit?' '+item.unit:'')});
  }
  // OCR quotation rows are reviewed evidence, not catalog matches or orders.
  const quoteSources:Source[]=[];
  if(doc.operatorPurpose==='Lista para cotação')for(const row of (doc.quoteRows??[]).slice(0,30)){
   if(!literal(row.description,240)||!Number.isFinite(Number(row.quantity))||Number(row.quantity)<=0||!Number.isSafeInteger(row.page)||row.page<1||!Number.isSafeInteger(row.line)||row.line<1)continue;
   quoteSources.push({messageId:doc.messageId,modality:'documento',location:'Página '+row.page+', linha '+row.line+' · OCR conferido',excerpt:row.description+' · '+row.quantity+' '+row.unit});
  }
  if(quoteSources.length)guidance.push({category:'document',title:'Preparação de cotação a partir da lista conferida',instruction:'Use o formulário comercial existente para conferir a associação de cada produto ao catálogo, apresentação e quantidade. Consulte os valores oficiais vigentes. A lista não confirma preço, disponibilidade ou pedido.',sources:quoteSources});
  if(docSources.length&&!quoteSources.length)guidance.push({category:'document',title:'Informações documentais a conferir',instruction:describeCrmDocumentNextStep(doc)+(doc.partial||doc.itemsPartial?' Leitura parcial: não concluir pelo conteúdo disponível.':''),sources:docSources.slice(0,5)});
 }
 for(const [e,modality,types] of [[input.audio,'áudio',['audio','ptt','voice']],[input.video,'vídeo',['video']]] as const){
  if(!e||!sourceMessage(e,[...types])||(modality==='vídeo')!==(e.modality==='video'))continue;
  if(literal(e.transcript,8000))for(const excerpt of split(e.transcript))sources.push({messageId:e.messageId,modality,location:modality==='áudio'?'Transcrição conferida':'Fala conferida · sem tempo por frase',excerpt});
  if(modality==='vídeo')for(const frame of (e.frames??[]).slice(0,3)){
   if(!Number.isFinite(frame.seconds)||frame.seconds<0||frame.seconds>120||!Number.isFinite(frame.confidence)||frame.confidence<60||frame.confidence>100||!literal(frame.text,1800))continue;
   for(const excerpt of split(frame.text))sources.push({messageId:e.messageId,modality,location:'Quadro '+formatVideoTime(frame.seconds)+' · OCR conferido',excerpt});
  }
 }
 for(const rule of rules){
  // Document fields are classified by the existing document helper, not
  // reconstructed into customer statements or used to generate a reply.
  const matches=sources.filter(s=>rule.pattern.test(normalize(s.excerpt)));
  const unique=[...new Map(matches.map(s=>[sourceKey(s),s])).values()].slice(0,4);
  if(unique.length)guidance.push({category:rule.category,title:rule.title,instruction:rule.instruction,sources:unique});
 }
 // A draft is offered only for the actual last inbound message, and only
 // from its reviewed speech. OCR is not a statement from the customer.
 const last=input.messages[input.messages.length-1];
 const lastReviewed=last&&last.sender==='customer'&&sources.filter(s=>s.messageId===last.id&&(s.location==='Transcrição conferida'||s.location==='Fala conferida · sem tempo por frase'));
 const matched=lastReviewed&&lastReviewed.length?rules.filter(rule=>lastReviewed.some(s=>rule.pattern.test(normalize(s.excerpt)))):[];
 const draft=input.canPrepareReply&&matched.length?['Olá! Recebi sua mensagem.',...matched.map(rule=>rule.reply)].join(' '):null;
 return {guidance,draft};
}
export type ReviewedMediaGuidance=ReturnType<typeof buildReviewedMediaGuidance>;
