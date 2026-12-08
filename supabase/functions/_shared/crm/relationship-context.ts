// L01.1: metadados existentes orientam a interpretação, nunca alteram cadastro,
// Resultado, Próxima Ação ou permissão de envio. Etiquetas livres não são instruções.
const RELATIONSHIPS = new Set(['cliente', 'fornecedor']);
const CONTACT_TYPES = new Set(['revendedor', 'cliente_final', 'orcamento', 'atacado']);
const RELATIONSHIP_TAGS = new Set(['fornecedor', 'cliente', 'revendedor', 'cliente final', 'atacado']);
const normalize = (value: unknown) => typeof value === 'string'
  ? value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() : '';

export const RELATIONSHIP_INTERPRETATION_RULE = 'A natureza do cadastro e as etiquetas de relacionamento são indícios de contexto, não a intenção do turno. Leia o assunto atual: fornecedor pode também comprar; cliente pode tratar assunto operacional. Não presuma venda, não force Resultado comercial sem evidência, não pergunte novamente a finalidade quando já estiver clara. Não exponha classificação ou etiquetas internas na mensagem.';

export function formatCrmRelationshipContext(context: {contact?: {relationshipType?: unknown; contactType?: unknown}; tags?: unknown} | null | undefined): string {
  const type = normalize(context?.contact?.relationshipType);
  const subtype = normalize(context?.contact?.contactType);
  const tags = Array.isArray(context?.tags) ? [...new Set(context.tags.map(normalize).filter(tag => RELATIONSHIP_TAGS.has(tag)))].slice(0, 6) : [];
  return `Natureza cadastrada: ${RELATIONSHIPS.has(type) ? type : 'não informada'} | Subtipo cadastrado: ${CONTACT_TYPES.has(subtype) ? subtype : 'não informado'} | Etiquetas de relacionamento: ${tags.join(', ') || 'nenhuma informada'}`;
}
