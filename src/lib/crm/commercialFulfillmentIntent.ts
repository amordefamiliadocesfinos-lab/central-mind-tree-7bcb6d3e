export type ExistingOrderFact = 'payment'|'freight'|'delivery'|'discount'|'status';
export function explicitInternalOrderReferences(message:string):string[]{
  return [...new Set((message.match(/\bPED-\d{5,12}\b/gi)??[]).map(s=>s.toUpperCase()))];
}
/** Only explicit current-order questions; never infer which recent purchase a customer means. */
export function requestedOrderFacts(message:string|null|undefined):ExistingOrderFact[]{
  const t=String(message??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const refs=explicitInternalOrderReferences(t);
  const existing=refs.length>0||/\b(?:meu|nosso|este|esse|o|do) pedido\b/.test(t);
  const facts:ExistingOrderFact[]=[];
  if(/\b(?:pagamento (?:confirmado|aprovado|recebido)|(?:confirmaram|receberam|confirmou|recebeu|caiu) (?:o |meu )?(?:pix|pagamento)|(?:pix|pagamento) (?:caiu|foi confirmado|foi recebido)|(?:ja )?(?:foi|esta) pago|ja paguei|ja fiz (?:o )?pix)\b/.test(t)||(existing&&/\b(?:pagamento|pago|recebimento)\b/.test(t)&&/\b(?:confirm|status|situacao|recebe|caiu|pago)/.test(t)))facts.push('payment');
  if(existing&&/\bfrete\b/.test(t))facts.push('freight');
  if(existing&&/\b(?:entrega|envio|enviado|retirada|retirar|transportadora|quando chega|quando envia|rastreio|rastreamento)\b/.test(t)&&!/\b(?:formas? de entrega|como funciona|posso mandar um uber|onde posso retirar)\b/.test(t))facts.push('delivery');
  if(refs.length&&/\bdesconto\b/.test(t)&&/\b(?:qual|quanto|valor|registrado|aplicado|concedido|combinado)\b/.test(t))facts.push('discount');
  if(existing&&/\b(?:status|situacao|como esta|ja esta pronto|ja ficou pronto)\b/.test(t))facts.push('status');
  return [...new Set(facts)];
}
export function isFreightPreparationQuestion(message:string|null|undefined):boolean{
  const t=String(message??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  return /\b(?:como (?:faco para saber|calcula[m]?|calcular|faco para calcular)|quais dados (?:precisa[m]?|sao necessarios))\b[^?\n]{0,90}\bfrete\b/.test(t);
}
export function isPaymentMethodsQuestion(message:string|null|undefined):boolean{
  const t=String(message??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  return /\b(?:quais? (?:sao )?(?:as )?(?:formas?|meios?|opcoes?) de pagamento|como (?:posso|podemos) pagar)\b/.test(t);
}

/** Natural follow-up about a value already discussed. Not a new quote. */
export function isQuotedValueInstallmentQuestion(message:string|null|undefined):boolean{
  const t=String(message??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
  return /^(?:e\s+)?(?:(?:esse|este|aquele|o)\s+(?:valor|total)\s+(?:(?:voce|voces)\s+)?(?:parcela[m]?|(?:pode|consegue|da para)\s+parcelar)|(?:parcela[m]?|(?:pode|consegue|da para)\s+parcelar)\s+(?:(?:esse|este|aquele|o)\s+)?(?:valor|total))\s*[?.!]*$/.test(t);
}

/** Credit, installments and due dates are not established by a payment-method FAQ. */
export function isCrmPaymentTermsQuestion(message:string|null|undefined):boolean{
  const t=String(message??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  return t.split(/(?<=[?!.])\s+|\n+/).some(isQuotedValueInstallmentQuestion) || /\b(?:parcelamento|parcelar|parcelado|quantas vezes|em quantas parcelas|sem juros|com juros|prazo (?:de|para) paga(?:mento|r)|pagar a prazo|pagar depois|venda a prazo|credito a prazo|limite de credito|boleto (?:a prazo|para \d+ dias))\b/.test(t);
}
