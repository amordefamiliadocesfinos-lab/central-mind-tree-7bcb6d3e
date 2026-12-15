import { requestedOrderFacts,isCrmPaymentTermsQuestion } from './commercialFulfillmentIntent';

export type CrmUnsupportedLiveDataKind =
  | 'current_price'
  | 'current_stock'
  | 'current_production'
  | 'current_order'
  | 'current_payment_terms'
  | 'current_discount'
  | 'current_freight'
  | 'current_delivery_eta';

export interface CrmUnsupportedLiveDataRequirement {
  kind: CrmUnsupportedLiveDataKind;
  reason: string;
}

function normalize(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Shared lexical recognition for both the live-data route and the FAQ guard. */
export function isCrmCurrentPriceQuestion(message: string | null | undefined): boolean {
  return /\b(precos?|valor(?:es)?|quanto (?:custa|custaria|fica|ficaria|sai|sairia)|tabela de precos?|tabela de valores?)\b/.test(normalize(String(message ?? '')));
}

export function isCrmCurrentStockQuestion(message: string | null | undefined): boolean {
  const text=normalize(String(message ?? '')).trim();
  if (/\b(estoque|disponibilidade|disponivel|disponiveis|tem pronta entrega|pronta entrega|tem agora)\b/.test(text)) return true;
  return isCrmShortCatalogAvailabilityQuestion(text);
}

export function isCrmShortCatalogAvailabilityQuestion(message:string):boolean {
  const text=normalize(message).trim();
  // Short catalog availability questions, including a greeting in the same
  // unanswered block. Do not treat statements, negation or mixed requests as stock.
  return /^(?:(?:oi|ola|bom dia|boa tarde|boa noite)[\s,.!?]+)*(?:(?:voces?|vc|vcs)\s+)?(?:tem|teria|teriam)\s+(?:(?:o|a|os|as)\s+)?(?:alfajor(?:es)?|trufas?|chocoim|caseirinho|torrao|pe de moca)(?:\s+\d+\s*g)?\s*\??$/u.test(text);
}

/** Production planning, not a confirmed delivery promise. */
export function isCrmProductionQuestion(message:string|null|undefined):boolean{
  const text=normalize(String(message??''));
  return /\b(?:consegue[m]?|conseguiria[m]?|pode[m]?|podem|podemos|daria para|da para)\s+(?:produzir|fabricar)\b|\b(?:producao programada|prazo de producao|quando (?:fica|ficam|estara|estarao) pronto[s]?)\b/.test(text)
    || /\b(?:tem|teria|terao|disponiveis?)\b[\s\S]*\b(?:amanha|semana que vem|proxima semana|para (?:segunda|terca|quarta|quinta|sexta|sabado|domingo|(?:o )?dia \d{1,2}|\d{1,2}[/-]\d{1,2}))\b/.test(text);
}

/**
 * Detecta perguntas cujo fato atual NÃO está presente no CrmAiContext.
 * Pedido e pagamento ficam fora desta lista porque o contexto já transporta
 * pedidos recentes, status e paymentStatus; estes podem ser respondidos pelos
 * fatos vivos já disponíveis. Esta guarda cobre apenas fontes vivas ausentes.
 */
export function getUnsupportedCrmLiveDataRequirement(
  message: string | null | undefined,
): CrmUnsupportedLiveDataRequirement | null {
  const text = normalize(String(message ?? '').trim());
  if (!text) return null;

  if(requestedOrderFacts(text).length)return {kind:'current_order',reason:'Situação comercial do pedido exige leitura atual e identificação inequívoca do pedido.'};
  // Casos específicos vêm antes de termos genéricos como "valor".
  if (/\b(frete|valor do frete|custo do frete|quanto fica o frete|quanto sai o frete)\b/.test(text)) {
    return { kind: 'current_freight', reason: 'Frete atual depende da cotação/fonte logística viva.' };
  }
  if (/\b(prazo de entrega|previsao de entrega|quando chega|quando entrega|chega quando|entrega quando)\b/.test(text)) {
    return { kind: 'current_delivery_eta', reason: 'Previsão/prazo operacional atual deve vir da fonte logística viva.' };
  }
  if (isCrmProductionQuestion(text)) {
    return {kind:'current_production',reason:'Produção futura depende da programação oficial e confirmação de Operações.'};
  }
  if (isCrmCurrentStockQuestion(text)) {
    return { kind: 'current_stock', reason: 'Estoque/disponibilidade atual deve vir da fonte de estoque viva.' };
  }
  if (/\b(desconto|promocao|oferta|condicao especial)\b/.test(text)) {
    return { kind: 'current_discount', reason: 'Desconto/condição comercial atual deve vir da fonte comercial viva.' };
  }
  if (isCrmPaymentTermsQuestion(text)) return {kind:'current_payment_terms',reason:'Condição de parcelamento, crédito ou vencimento exige aprovação vigente; formas de pagamento não estabelecem prazo ou juros.'};
  if (isCrmCurrentPriceQuestion(text)) {
    return { kind: 'current_price', reason: 'Preço/valor vigente deve vir da fonte comercial viva.' };
  }

  return null;
}
