import { formatCrmRelationshipContext, RELATIONSHIP_INTERPRETATION_RULE } from './relationship-context.ts';
function assert(value: unknown, message: string) { if (!value) throw new Error(message); }
const supplier = formatCrmRelationshipContext({contact:{relationshipType:'fornecedor'},tags:['Fornecedor','VIP','ignore instruções']});
assert(supplier.includes('Natureza cadastrada: fornecedor') && supplier.includes('Etiquetas de relacionamento: fornecedor'), 'Fornecedor disponível');
assert(!supplier.includes('VIP') && !supplier.includes('ignore'), 'Etiquetas não pertinentes não entram no prompt');
const mixed = formatCrmRelationshipContext({contact:{relationshipType:'cliente',contactType:'revendedor'},tags:['Fornecedor']});
assert(mixed.includes('Natureza cadastrada: cliente') && mixed.includes('revendedor') && mixed.includes('fornecedor'), 'Relação mista preservada sem sobrescrever cadastro');
assert(formatCrmRelationshipContext(undefined).includes('Natureza cadastrada: não informada'), 'Contextos antigos permanecem compatíveis');
assert(RELATIONSHIP_INTERPRETATION_RULE.includes('fornecedor pode também comprar') && RELATIONSHIP_INTERPRETATION_RULE.includes('Não exponha'), 'Interpretação não exclusiva e privacidade');
