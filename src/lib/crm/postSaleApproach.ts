import { isWaitingCustomerState } from './priority';
import type { PostSaleEligibilitySignal } from './postSale';
import type { CrmAiContext } from './aiContext';
import { canUseCrmSalesContext } from './commercialDirection';

export interface PostSaleApproachContext {
  optOut: boolean;
  conversationState: string | null;
  needsReply: boolean;
  lastInboundAt: string | null;
  lastOutboundAt: string | null;
  messages?: readonly PostSaleContextMessage[];
}

export interface PostSaleApproachDecision {
  allowed: boolean;
  reason: string;
}

function hasCurrentInbound(context: PostSaleApproachContext) {
  if (!context.lastInboundAt) return false;
  const inboundAt = Date.parse(context.lastInboundAt);
  if (!Number.isFinite(inboundAt)) return false;
  if (!context.lastOutboundAt) return true;
  const outboundAt = Date.parse(context.lastOutboundAt);
  return !Number.isFinite(outboundAt) || inboundAt > outboundAt;
}

/**
 * F3-D — autorização pura para preparar uma abordagem proativa de pós-venda.
 *
 * O pós-venda elegível é um sinal comercial, não uma obrigação automática.
 * Esta função não cria tarefa, não envia mensagem e não altera estado.
 * Ela apenas protege a futura ação humana assistida contra conflitos claros:
 * - opt-out comercial;
 * - inbound atual que exige resposta no fluxo normal;
 * - conversa em estado canônico de espera do cliente.
 */

/** R04: a data registrada não comprova recebimento. A janela recente é
 * consultiva: um relato posterior pode pertencer a outro pedido, por isso
 * solicita revisão, nunca altera o pedido ou registra Resultado.
 */
export interface PostSaleContextMessage {
  direction: string;
  content: string;
  createdAt: string;
  contentAvailability?: string;
}
export function getPostSaleDeliveryReview(
  postSale: PostSaleEligibilitySignal | null,
  messages: readonly PostSaleContextMessage[],
): string | null {
  if (!postSale?.eligible || !postSale.deliveryDate) return null;
  const date = postSale.deliveryDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  // São Paulo: comparar datas civis do relato com a data registrada,
  // sem tratar o início UTC como meia-noite local.
  const localDay = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const hasConflict = messages.some(message => {
    if (message.direction !== 'inbound' || message.contentAvailability === 'audio_untranscribed') return false;
    const timestamp = Date.parse(message.createdAt);
    if (!Number.isFinite(timestamp)) return false;
    const parts = localDay.formatToParts(new Date(timestamp));
    const day = ['year','month','day'].map(type => parts.find(part => part.type === type)?.value).join('-');
    if (day < date) return false;
    const text = String(message.content ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    return /\b(?:atrasad[oa]s?|atraso|atrasou|reentrega|avaria|avariad[oa]s?|extravio|extraviad[oa]s?|nao (?:chegou|recebi|recebemos|entregaram)|ainda (?:nao chegou|nao recebi|nao recebemos|aguardando)|(?:pedido|encomenda|produto|caixa|mercadoria|embalagem).{0,45}(?:danificad[oa]|amassad[oa]|quebrad[oa]|faltando)|(?:entrega|pedido|encomenda).{0,35}(?:nao chegou|nao receb|nao entreg))\b/u.test(text);
  });
  return hasConflict
    ? 'Há relato do cliente na data registrada ou depois sobre atraso, reentrega, avaria ou não recebimento. Confira o pedido e a situação real antes de preparar pós-venda; uma resposta enviada ou data atingida não comprova recebimento. A associação ao pedido ainda precisa de conferência.'
    : null;
}

export function evaluatePostSaleApproach(
  postSale: PostSaleEligibilitySignal | null,
  context: PostSaleApproachContext,
): PostSaleApproachDecision {
  if (!postSale?.eligible) {
    return { allowed: false, reason: 'Não há pós-venda elegível para preparar agora.' };
  }

  const deliveryReview = getPostSaleDeliveryReview(postSale, context.messages ?? []);
  if (deliveryReview) return { allowed: false, reason: deliveryReview };

  if (context.optOut) {
    return { allowed: false, reason: 'Contato com opt-out comercial ativo; não iniciar abordagem proativa de pós-venda.' };
  }

  if (context.needsReply || hasCurrentInbound(context)) {
    return {
      allowed: false,
      reason: 'Há uma interação atual do cliente que deve ser tratada pelo fluxo normal antes de iniciar um pós-venda proativo.',
    };
  }

  if (isWaitingCustomerState(context.conversationState)) {
    return {
      allowed: false,
      reason: 'O atendimento está aguardando o cliente; o pós-venda não deve criar uma segunda abordagem concorrente.',
    };
  }

  return {
    allowed: true,
    reason: 'Pós-venda elegível e sem conflito operacional atual; o operador pode preparar uma mensagem para revisão manual.',
  };
}

type ExistingPostSaleObligation={title:string|null;dueAt:string|null;source:'official_task'|'contact'};
function isPostSaleObligation(obligation:ExistingPostSaleObligation|null|undefined){
  const title=String(obligation?.title??'').normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase();
  return ['realizar pos-venda','acompanhar pos-venda','confirmar recebimento','avaliar experiencia','tratar/acompanhar ocorrencia'].includes(title);
}
/** Preserve the existing human obligation instead of suggesting a second
 * proactive approach before the already scheduled moment. No new task. */
export function getPostSaleScheduledReview(postSale:PostSaleEligibilitySignal|null,obligation:ExistingPostSaleObligation|null|undefined,now=new Date()):string|null{
  if(!postSale?.eligible||!isPostSaleObligation(obligation)||!obligation?.dueAt)return null;
  const due=Date.parse(obligation.dueAt);
  if(!Number.isFinite(due)||due<=now.getTime())return null;
  const when=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}).format(new Date(due));
  return 'Já existe uma obrigação de pós-venda: '+obligation.title+' · '+when+'. Preserve o acompanhamento agendado; não é necessário criar outra tarefa ou antecipar uma nova abordagem.';
}
export function withExistingPostSaleObligation(postSale:PostSaleEligibilitySignal,obligation:ExistingPostSaleObligation|null|undefined):PostSaleEligibilitySignal{
  return postSale.eligible&&isPostSaleObligation(obligation)?{...postSale,reason:postSale.reason+' Utilize a obrigação existente: '+obligation!.title+'. Não é necessário criar outra tarefa.'}:postSale;
}
/** Asking about receipt is not a confirmation of receipt. Use the order
 * number only when the freshly checked candidate is the exact linked order. */
export function preparePostSaleCheckIn(postSale:PostSaleEligibilitySignal,linked:{orderId:string;number:string}|undefined):string|null{
  if(!postSale.eligible||!postSale.orderId)return null;
  const ref=linked&&linked.orderId===postSale.orderId&&/^PED-\d{5,12}$/.test(linked.number)?'pedido '+linked.number:'seu pedido';
  return 'Olá! Tudo bem? Gostaria de saber se o '+ref+' chegou direitinho e se está tudo certo com os produtos.';
}


/** Literal manifestations on the current linked order. This is a suggestion
 * only; the canonical result/next-action writer remains under operator review. */
export function recognizeLinkedPostSaleFeedback(context:CrmAiContext):{code:string;orderId:string;number:string;evidence:string;reason:string;reply:string}|null{
  const linked=context.linkedOrderReference;
  const last=context.messages?.at(-1),previous=context.messages?.at(-2);
  const lastCode=context.lastResult?.code??'';
  if(!linked||!context.conversation?.id||!context.contact||context.contact.optOut||!canUseCrmSalesContext(context)
    ||context.lastResultAt!==linked.resultAt||!['CRM-RES-020','CRM-RES-021','CRM-RES-023','CRM-RES-024','CRM-RES-025','CRM-RES-026','CRM-RES-027','CRM-RES-028','CRM-RES-029'].includes(lastCode)
    ||!last||last.direction!=='inbound'||last.contentAvailability==='audio_untranscribed'||previous?.direction==='inbound')return null;
  const at=Date.parse(last.createdAt),base=Date.parse(linked.resultAt);
  if(!Number.isFinite(at)||!Number.isFinite(base)||at<=base||at-base>30*86400000||!/^PED-\d{5,12}$/.test(linked.number))return null;
  const norm=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim().replace(/[!.]+$/,'').trim();
  let t=norm(last.content);
  const refs=t.match(/\bped-\d{5,12}\b/g)??[];
  if(refs.length>1||refs.some(v=>v!==linked.number.toLowerCase())||/\b(?:outro|novo|anterior|antigo) pedido\b|\?/.test(t))return null;
  // General feedback such as "gostei" is not enough without explicit order
  // reference or an immediately preceding question about this linked order.
  const prev=previous?.direction==='outbound'&&previous.contentAvailability!=='audio_untranscribed'?norm(previous.content):'';
  const priorAt=Date.parse(previous?.createdAt??'');
  const explicit=refs.length===1||/\b(?:esse|este|desse|deste) pedido\b/.test(t);
  const contextual=Number.isFinite(priorAt)&&priorAt>=base&&priorAt<at&&
    prev.includes(linked.number.toLowerCase())&&/\b(?:chegou|recebeu|recebimento|produtos|problema|resolvido|experiencia|reposicao)\b/.test(prev)&&previous!.content.includes('?');
  if(!explicit&&!contextual)return null;
  t=t.replace(/\bped-\d{5,12}\b/g,'').replace(/\s+/g,' ').trim();
  const openIssue=['CRM-RES-024','CRM-RES-028'].includes(lastCode);
  let code:string,reason:string,reply:string;
  // The unresolved issue takes precedence over generic satisfaction or sales.
  if(/^(?:(?:ainda )?nao (?:recebi|recebemos|chegou)(?: (?:o|meu|esse|este) pedido)?|(?:o|meu|esse|este) pedido (?:ainda )?nao chegou|(?:o|meu|esse|este) pedido (?:chegou|veio) (?:danificado|amassado|incompleto|com avaria|com produtos faltando)|(?:recebi|recebemos) (?:o|meu|esse|este) pedido (?:danificado|amassado|incompleto|com avaria)|(?:os )?produtos (?:chegaram|vieram) (?:danificados|estragados)|faltaram produtos)$/.test(t)){
    code='CRM-RES-024';reason='Cliente relatou problema ou não recebimento. Preserve a ocorrência e confira o pedido com Operações; não presuma a causa nem a solução.';reply='Sinto muito pelo ocorrido. Vou conferir o pedido e acompanhar a situação para entender o que aconteceu e orientar a solução.';
  }else if(openIssue&&/^(?:(?:o )?problema (?:foi|esta) resolvido|(?:o )?problema (?:do|desse) pedido (?:foi|esta) resolvido|(?:agora )?recebi (?:o|meu|esse|este) pedido e esta tudo certo|resolveram (?:o )?problema)$/.test(t)){
    code='CRM-RES-025';reason='Cliente declarou resolução do problema. Confira a ocorrência vinculada e a suficiência da solução antes de registrar; uma resposta enviada não encerra o tratamento.';reply='Obrigado por confirmar! Fico à disposição se precisar de mais alguma coisa.';
  }else if(openIssue)return null;
  else if(/^(?:(?:recebi|recebemos)(?: (?:o|meu|esse|este) pedido)?(?:,? (?:e )?(?:esta )?tudo certo|,? (?:e )?chegou direitinho)|(?:o|meu|esse|este) pedido chegou (?:direitinho|tudo certo|em perfeito estado)|chegou direitinho|chegou tudo certo)$/.test(t)){
    code='CRM-RES-023';reason='Cliente confirmou recebimento adequado. Não equivale a confirmação de pagamento ou satisfação com o produto.';reply='Que bom que chegou tudo certo! Obrigado por confirmar.';
  }else if(/^(?:(?:adorei|adoramos) (?:os produtos|o pedido|esse pedido|este pedido|esse produto)|(?:gostei muito|gostamos muito) (?:dos produtos|do pedido|desse pedido|desse produto))$/.test(t)){
    code='CRM-RES-026';reason='Cliente relatou experiência positiva; não presume necessidade de reposição.';reply='Que bom saber disso! Muito obrigado pelo retorno.';
  }else if(/^(?:nao gostei|nao gostamos) (?:dos produtos|do pedido|desse pedido|desse produto)$/.test(t)){
    code='CRM-RES-028';reason='Cliente relatou experiência negativa, sem causa definida. Solicite esclarecimento e aproveite o acompanhamento existente.';reply='Sinto muito que a experiência não tenha sido como esperava. Pode me contar o que não ficou bom para avaliarmos?';
  }else if(/^(?:quero|preciso de|queremos|precisamos de) (?:uma )?reposicao(?: (?:do|desse) pedido)?$/.test(t)){
    code='CRM-RES-032';reason='Cliente solicitou reposição. Conduza a nova compra pelo fluxo existente, conferindo itens, disponibilidade e condições atuais, sem presumir novo pedido.';reply='Claro! Quais produtos e quantidades você quer repor? Vou conferir as condições e a disponibilidade.';
  }else if(/^(?:meu estoque esta baixo|meu estoque acabou|estou com estoque baixo)$/.test(t)){
    code='CRM-RES-031';reason='Cliente informou estoque baixo; avaliar a necessidade sem presumir uma compra.';reply='Entendi! Você gostaria de avaliar uma reposição?';
  }else return null;
  return {code,orderId:linked.orderId,number:linked.number,evidence:last.content.slice(0,180),reason:'Pedido vinculado '+linked.number+'. '+reason,reply};
}
