import type { CrmPrivateReviewScope } from './privateDocumentPilot';

export type CrmDocumentEvidenceField = {
  label: string; value: string; page: number; line: number; source: 'pdf_text' | 'ocr';
};
export type CrmDocumentAssistantEvidence = CrmPrivateReviewScope & {
  origin?: 'private_asset'|'historical_reference';
  kind: string; fields: CrmDocumentEvidenceField[]; partial: boolean;
};
export type CrmDocumentEvidenceChange = (scope: CrmPrivateReviewScope, evidence: CrmDocumentAssistantEvidence | null) => void;
const uuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const safe = (s: unknown, max: number): s is string => typeof s === 'string' && s.length > 0 && s.length <= max && !/[\u0000-\u001f<>]/.test(s);
const allowed = new Set([
  'Valor declarado no comprovante','Data/hora declarada','Descrição no comprovante','Recebedor declarado','Pagador declarado',
  'Valor declarado','Valor unitário','Valor total','Subtotal','Desconto','Frete','Quantidade declarada','Produto',
  'Pedido','Orçamento','Data','Emissão','Vencimento','Condição de pagamento','Fornecedor','Cliente','Empresa','Nome fantasia','Cidade','UF'
]);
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
  if (!fields.length) return null;
  return {contactId:scope.contactId,conversationId:scope.conversationId,messageId:scope.messageId,origin,kind:r.documentKind,fields,partial:r.partial===true};
}
export function sameCrmDocumentScope(a: CrmPrivateReviewScope | null | undefined, b: CrmPrivateReviewScope) {
  return !!a && a.contactId===b.contactId && a.conversationId===b.conversationId && a.messageId===b.messageId;
}
export function describeCrmDocumentNextStep(e: CrmDocumentAssistantEvidence) {
  if(e.kind==='Comprovante de pagamento') return 'Conferir valor, recebedor e data com o pedido e a movimentação financeira oficial. O documento não confirma quitação.';
  if(e.kind==='Orçamento') return 'Conferir itens, quantidades, valores e condições com o fornecedor ou cliente antes de decidir.';
  if(e.kind==='Pedido') return 'Conferir itens, quantidades, preços e disponibilidade com o pedido oficial antes de registrar.';
  return 'Conferir as informações documentais com a conversa e o cadastro, sem presumir titularidade ou fato comercial.';
}
