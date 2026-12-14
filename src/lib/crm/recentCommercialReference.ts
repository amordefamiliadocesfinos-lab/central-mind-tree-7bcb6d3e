/** R02: only evidence from the already loaded current conversation.
 * A mention is NOT a verified commitment; no drafting, send or writer here.
 */
export interface CommercialReferenceMessage {
  id: string;
  conversation_id: string;
  sender: string;
  content?: string | null;
  created_at?: string | null;
  source?: string | null;
  message_type?: string | null;
  delivery_status?: string | null;
}
export type CommercialReferenceKind = 'data/prazo' | 'valor/condição' | 'quantidade';
export function commercialReferenceKinds(text: string): CommercialReferenceKind[] {
  const value = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const kinds: CommercialReferenceKind[] = [];
  if (/\b(?:segunda|terca|quarta|quinta|sexta|sabado|domingo|amanha|hoje|prazo|entrega|retirada)\b|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b|\b\d{1,2}(?::\d{2}|h\d{0,2})\b/u.test(value)) kinds.push('data/prazo');
  if (/\br\$\s*\d|\b\d+(?:[.,]\d+)?\s*(?:reais|%|por cento)|\b(?:preco|valor|desconto|frete|parcelas?|pagamento|condic(?:ao|oes))\b/u.test(value)) kinds.push('valor/condição');
  if (/\b\d+(?:[.,]\d+)?\s*(?:unidades?|un|trufas?|alfajores?|caixas?|pacotes?|kits?|kg|quilos?|gramas?)\b|\bquantidade\b/u.test(value)) kinds.push('quantidade');
  return kinds;
}
export function recentCommercialReferences(
  messages: readonly CommercialReferenceMessage[],
  conversationId: string | null,
  draft: string,
): { message: CommercialReferenceMessage; kinds: CommercialReferenceKind[] }[] {
  if (!conversationId || !draft.trim()) return [];
  const found: { message: CommercialReferenceMessage; kinds: CommercialReferenceKind[] }[] = [];
  const covered = new Set<CommercialReferenceKind>();
  const latest = messages.filter(m => m.conversation_id === conversationId && m.sender === 'agent'
    && m.message_type === 'text' && ['crm','mobile','provider','legacy'].includes(m.source ?? '')
    && ['sent','delivered','read'].includes(m.delivery_status ?? '')
    && Number.isFinite(Date.parse(m.created_at ?? '')) && Boolean(m.content?.trim()))
    .sort((a,b) => Date.parse(b.created_at!) - Date.parse(a.created_at!) || b.id.localeCompare(a.id));
  for (const message of latest) {
    const kinds = commercialReferenceKinds(message.content ?? '').filter(k => !covered.has(k));
    if (!kinds.length) continue;
    kinds.forEach(k => covered.add(k));
    found.push({ message, kinds });
    if (covered.size === 3) break;
  }
  return found;
}


type ProposalTurnMessage={direction:string;content:string;createdAt:string;contentAvailability?:string};
function currentCrmProposalTurn(messages:readonly ProposalTurnMessage[]){
  const last=messages.at(-1),previous=messages.at(-2);
  if(!last||!previous||last.direction!=='inbound'||previous.direction!=='outbound'
    ||last.contentAvailability==='audio_untranscribed'||previous.contentAvailability==='audio_untranscribed')return null;
  const at=Date.parse(last.createdAt),priorAt=Date.parse(previous.createdAt);
  if(!Number.isFinite(at)||!Number.isFinite(priorAt)||priorAt>at||at-priorAt>30*86400000)return null;
  const norm=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
  const quote=norm(previous.content),request=norm(last.content);
  if(!/\b(?:total|orcamento|proposta|fica tudo|fica em|da um total)\b/.test(quote)||!/\br\$\s*\d/.test(quote)
    ||!/\b(?:trufas?|alfajor(?:es)?|chocoim|caseirinho|torrao|pe de moca)\b/.test(quote))return null;
  // A message reporting a completed/confirmed order is not a quote.
  if(/\b(?:pagamento confirmado|pedido confirmado|pedido pago|pedido enviado|ja foi pago|pedido entregue|pedido cancelado)\b|\bped-\d{5,12}\b/.test(quote))return null;
  return {previous:previous.content,requested:last.content,quote,request};
}

/** Recognize a narrow proposal revision in the active thread. The original
 * text is a reference, not proof of delivery, acceptance or a binding price. */
export function currentCrmProposalRevision(
  messages:readonly {direction:string;content:string;createdAt:string;contentAvailability?:string}[],
):{kind:'composition'|'retain_value';previous:string;requested:string}|null{
  const turn=currentCrmProposalTurn(messages);
  if(!turn)return null;
  const {request}=turn;
  if(/^(?:e\s+)?(?:voce\s+)?(?:mantem|pode manter|consegue manter)\s+(?:o mesmo|esse|este|o)\s+(?:valor|preco|total)\s*[?.!]*$/.test(request)){
    return {kind:'retain_value',previous:turn.previous,requested:turn.requested};
  }
  // Exact quantities and familiar family/presentation labels, not a generic
  // "retirar" (which may mean pickup), or an inferred change from a question.
  const product=String.raw`(?:trufas?(?:\s+(?:30|40)\s*g)?|alfajor(?:es)?(?:\s+60\s*g)?|chocoim(?:\s+34\s*g)?|caseirinho(?:\s+32\s*g)?|torrao(?:\s+70\s*g)?|pe de moca(?:\s+35\s*g)?)`;
  const line=String.raw`[1-9]\d{0,5}\s+(?:(?:unidades?|bandejas?|caixas?|kits?|displays?)\s+de\s+)?${product}`;
  const change=new RegExp(String.raw`^(?:(?:e\s+)?se\s+(?:forem|fossem)|(?:pode|consegue|podemos)\s+(?:mudar|alterar|trocar)\s+para|(?:quero|vamos)\s+(?:mudar|alterar|trocar)\s+para|(?:pode|consegue|quero)\s+acrescentar)\s+${line}(?:\s*,?\s*quanto\s+(?:fica|ficaria))?\s*[?.!]*$`);
  const remove=new RegExp(String.raw`^(?:pode|consegue|quero)\s+(?:retirar|remover)\s+${line}\s+da\s+proposta\s*[?.!]*$`);
  if(change.test(request)||remove.test(request))return {kind:'composition',previous:turn.previous,requested:turn.requested};
  return null;
}


/** Explicit decisions about one immediately preceding commercial proposal.
 * A customer decision does not establish a registered sale or a financial fact. */
export function currentCrmProposalDecision(messages:readonly ProposalTurnMessage[]):
  {kind:'accepted'|'reviewing'|'deferred'|'counteroffer';previous:string;requested:string}|null{
  const turn=currentCrmProposalTurn(messages);
  if(!turn)return null;
  const {quote,request,previous,requested}=turn;
  // Alternatives and tentative quotes need selection or verification first.
  if(/\b(?:opcao|opcoes|alternativa|alternativas|ou|estimativa|simulacao|provisorio|a confirmar|vou conferir|vou calcular)\b/.test(quote)
    ||(quote.match(/\btotal\b/g)||[]).length>1)return null;
  if(/^(?:aceito (?:a|essa|esta) proposta|aceito (?:o|esse|este) valor|(?:pode|vamos) fechar(?: (?:o pedido|a proposta))?|quero fechar(?: (?:o pedido|a proposta))?|pode fazer o pedido)[.!]*$/.test(request))
    return {kind:'accepted',previous,requested};
  if(/^(?:vou analisar(?: a proposta| o orcamento)?|vou avaliar(?: a proposta| o orcamento)?|estou analisando(?: a proposta| o orcamento)?)[.!]*$/.test(request))
    return {kind:'reviewing',previous,requested};
  if(/^(?:vou pensar(?: melhor| mais um pouco)?|vou decidir depois|depois decido|depois te aviso|te aviso depois|vou deixar para depois)[.!]*$/.test(request))
    return {kind:'deferred',previous,requested};
  const offer=/^(?:consegue fazer por|pode fazer por|faz por|fecha por|consegue fechar por|pode fechar por)\s+r\$\s*(\d{1,7})(?:,(\d{1,2}))?\s*[?.!]*$/.exec(request);
  if(offer&&Number(offer[1])*100+Number((offer[2]??'').padEnd(2,'0'))>0)
    return {kind:'counteroffer',previous,requested};
  return null;
}


/** A06.2: internal evidence from the immediately preceding operator turn.
 * Not approval, validity check, quote or financial fact. Never copy an
 * arbitrary message or use a different conversation. */
type ConditionMessage=ProposalTurnMessage&{sender?:string|null};
type ConditionKind='current_discount'|'current_payment_terms'|'current_freight'|'current_delivery_eta';
const conditionText=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim().replace(/\s+/g,' ');
const conditionRequests:Record<ConditionKind,RegExp>={
 current_discount:/^(?:e )?(?:(?:voces? )?(?:mantem|pode manter|consegue manter) (?:o|esse|este) desconto|(?:o|esse|este) desconto (?:continua|ainda e valido|continua valido))\s*[?.!]*$/,
 current_payment_terms:/^(?:e )?(?:(?:voces? )?(?:mantem|pode manter|consegue manter) (?:o|esse|este) parcelamento|(?:o|esse|este) parcelamento (?:continua|ainda e valido|continua valido))\s*[?.!]*$/,
 current_freight:/^(?:e )?(?:(?:voces? )?(?:mantem|pode manter|consegue manter) (?:o|esse|este) frete|(?:o|esse|este) frete (?:continua|ainda e valido|continua valido|continua o mesmo))\s*[?.!]*$/,
 current_delivery_eta:/^(?:e )?(?:(?:voces? )?(?:mantem|pode manter|consegue manter) (?:o|esse|este) prazo de entrega|(?:o|esse|este) prazo de entrega (?:continua|continua o mesmo|ainda e valido|continua valido))\s*[?.!]*$/,
};
const conditionLines:Record<ConditionKind,RegExp>={
 current_discount:/^desconto\s*:\s*(?:r\$\s*(?:\d{1,3}(?:\.\d{3})+|\d{1,8})(?:,\d{2})?|\d{1,2}(?:,\d{1,2})?\s*%)$/,
 current_payment_terms:/^(?:parcelamento|pagamento)\s*:\s*[1-9]\d?\s*(?:x|vezes|parcelas)(?:\s+(?:sem|com) juros)?$/,
 current_freight:/^frete\s*:\s*r\$\s*(?:\d{1,3}(?:\.\d{3})+|\d{1,8})(?:,\d{2})?$/,
 current_delivery_eta:/^(?:prazo de entrega|previsao de entrega)\s*:\s*(?:[1-9]\d?\s*(?:dias?(?: uteis)?|horas?)|\d{1,2}\/\d{1,2}\/\d{4})$/,
};
export function describeCurrentCrmConditionEvidence(messages:readonly ConditionMessage[],kind:ConditionKind):string|null{
 const last=messages.at(-1),previous=messages.at(-2);
 if(!last||!previous||last.direction!=='inbound'||previous.direction!=='outbound'||previous.sender!=='agent'
   ||last.contentAvailability==='audio_untranscribed'||previous.contentAvailability==='audio_untranscribed'
   ||!conditionRequests[kind].test(conditionText(last.content)))return null;
 const at=Date.parse(last.createdAt),prior=Date.parse(previous.createdAt);
 if(!Number.isFinite(at)||!Number.isFinite(prior)||prior>at||at-prior>30*86400000)return null;
 if(/\b(?:cancelad[oa]|desconsider[ae]|corrigindo|nao vale|nao mantemos|substituid[oa]|pedido confirmado|pagamento confirmado)\b/.test(conditionText(previous.content)))return null;
 const candidates=previous.content.split(/\r?\n/).map(conditionText).filter(l=>conditionLines[kind].test(l));
 if(candidates.length!==1)return null;
 return 'Referência interna da mensagem anterior do operador ('+previous.createdAt.slice(0,10)+'): '+candidates[0]+'. Preserve para conferência desta negociação; não comprova vigência, aprovação ou compromisso atual.';
}

/** Recognize explicitly labeled preparation facts in the unanswered block
 * of a simple freight question. No rate or reuse of older shipping details. */
export function describeCurrentCrmFreightInputs(messages:readonly ConditionMessage[]):string|null{
 const pending:ConditionMessage[]=[];
 for(let i=messages.length-1;i>=0;i--){
   const message=messages[i];
   if(message.direction==='outbound')break;
   if(message.direction!=='inbound'||message.contentAvailability==='audio_untranscribed')return null;
   pending.unshift(message);
 }
 const lines=pending.flatMap(m=>m.content.split(/\r?\n/)).map(conditionText).filter(Boolean);
 const greeting=/^(?:(?:oi|ola)[ ,]+)?(?:bom dia|boa tarde|boa noite)[!.]*$|^(?:oi|ola)[!.]*$/;
 const request=/^(?:quanto (?:custa|fica|sai) o frete|qual (?:e )?o valor do frete|pode (?:calcular|cotar) o frete|qual (?:e )?o frete)\s*[?.!]*$/;
 const fields:Record<string,string[]>={'produto':[],'quantidade':[],'apresentação':[],'CEP':[]};
 let requests=0;
 for(const line of lines){
   if(greeting.test(line))continue;
   if(request.test(line)){requests++;continue;}
   const m=/^(produtos?|quantidades?|apresentacao|cep)(?:\s*[:=-]\s*|\s+)(.+)$/.exec(line);
   if(!m)return null;
   const key=m[1]==='cep'?'CEP':m[1]==='apresentacao'?'apresentação':m[1].startsWith('produto')?'produto':'quantidade';
   const value=m[2].trim();
   const valid=key==='CEP'?/^\d{5}-?\d{3}$/.test(value):key==='quantidade'?/^[1-9]\d{0,6}(?:[.,]\d{1,3})?(?:\s+(?:un|unidades?|kg|g|caixas?|pacotes?|bandejas?|kits?))?$/.test(value):/^[a-z0-9][a-z0-9 .-]{1,99}$/.test(value)&&!/\b(?:preco|desconto|pagamento|parcelamento|prazo|frete|confirmado|nao|ou|e)\b/.test(value);
   if(!valid)return null;
   fields[key].push(key==='CEP'?value.replace('-',''):value);
 }
 if(requests!==1||!Object.values(fields).some(v=>v.length))return null;
 const supplied:string[]=[],missing:string[]=[],ambiguous:string[]=[];
 for(const [key,values] of Object.entries(fields)){
   const unique=new Set(values);
   if(!unique.size)missing.push(key);
   else if(unique.size===1)supplied.push(key);
   else ambiguous.push(key);
 }
 return 'Preparação de frete · dados explicitamente informados no bloco atual: '+(supplied.join(', ')||'nenhum reconciliado')+'.'+
   (missing.length?' Ainda não identificados nos campos explícitos: '+missing.join(', ')+'.':'')+
   (ambiguous.length?' Informações divergentes: '+ambiguous.join(', ')+'; conferir com o cliente.':'')+
   ' Consulte os dados já fornecidos antes de solicitar novamente; confirme identidade, quantidade, apresentação e destino na fonte logística oficial. Nenhuma cotação ou prazo foi calculado.';
}
