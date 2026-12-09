import type { CrmAiContext } from './aiContext';

export type CrmCommercialDirection = 'purchase' | 'sale' | 'other' | 'unknown';
type DirectionContext = Pick<CrmAiContext, 'contact' | 'messages'>;
const plain = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const request = /\b(?:quero comprar|queremos comprar|preciso comprar|precisamos comprar|gostaria de comprar|gostariamos de comprar|preciso de|precisamos de|quero pedir|queremos pedir|quero encomendar|queremos encomendar|me (?:manda|envia|passe|passa) (?:um |o )?orcamento|nos (?:mande|envie|passe) (?:um |o )?orcamento|quanto custa|qual (?:o )?(?:preco|valor)|(?:pode|consegue) (?:me |nos )?(?:enviar|mandar|fornecer|separar|cotar)|(?:vou|vamos) (?:precisar|pedir|comprar))\b/;
const offer = /\b(?:temos para venda|temos disponivel|temos em estoque|posso te vender|podemos fornecer|posso te fornecer|posso te oferecer|podemos oferecer|segue (?:o |nosso )?orcamento|segue (?:a |nossa )?cotacao|posso separar para voce)\b/;
const admin = /\b(?:nota fiscal|segunda via|xml|danfe|boleto|comprovante|manutencao|assistencia tecnica)\b/;
export function deriveCrmCommercialDirection(context: DirectionContext): CrmCommercialDirection {
  // Cadastro orienta interpretação, mas não determina quem compra.
  // Prioriza o último sinal explícito dentro da janela recente.
  for (const m of [...(context.messages ?? [])].slice(-8).reverse()) {
    if (m.direction !== 'inbound' && m.direction !== 'outbound') continue;
    if (m.contentAvailability === 'audio_untranscribed') continue;
    const text = plain(m.content);
    if (/^(?:\[|mensagem nao suportada)/.test(text)) continue;
    // Negação ou citação explícita não é uma intenção afirmativa segura.
    if (/\b(?:nao (?:quero|queremos|preciso|precisamos|vou|vamos|posso|podemos)|voce disse|voces disseram)\b/.test(text)) continue;
    const buying = request.test(text);
    const selling = offer.test(text);
    if (buying && selling) return 'unknown';
    if (buying) return m.direction === 'outbound' ? 'purchase' : 'sale';
    if (selling) return m.direction === 'outbound' ? 'sale' : 'purchase';
    if (admin.test(text)) return 'other';
  }
  return 'unknown';
}

/** Rotas locais de venda não devem assumir que uma conversa com fornecedor é venda. */
export function canUseCrmSalesContext(context: DirectionContext): boolean {
  const direction = deriveCrmCommercialDirection(context);
  return direction === 'sale' || (direction === 'unknown' && plain(context.contact?.relationshipType) !== 'fornecedor');
}
