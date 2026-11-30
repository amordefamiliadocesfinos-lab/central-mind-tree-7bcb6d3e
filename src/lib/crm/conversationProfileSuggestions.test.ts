import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeLocalText, interpretLocalDocument, validateLocalDocumentMetadata, validateLocalPdfHeader, LOCAL_DOCUMENT_MAX_BYTES, LOCAL_DOCUMENT_MAX_CHARS, LOCAL_DOCUMENT_MAX_PAGES } from './localDocumentEvidence';
import { proposeCrmConversationProfileFields, buildCrmConversationSaveReport, normalizeCrmFiscalDocument, buildCrmAttachmentReview, CRM_ATTACHMENT_REVIEW_LIMIT } from './conversationProfileSuggestions';
import { assertCrmDocumentFillPrecondition, buildContactProfilePatch, getContactPatchConflicts } from './contactEditContract';

const msg = (id: string, sender: string, content: string, created_at = '2026-11-27T12:00:00Z') => ({
  id, sender, content, created_at, message_type: 'text',
});

test('B1 extracts labelled contact evidence only from customer messages', () => {
  const result = proposeCrmConversationProfileFields([
    msg('a', 'customer', 'Meu nome é Maria Silva\nE-mail: maria@example.com\nCEP: 88220-000\nCidade: Itapema\nMeu telefone é (47) 99999-9999'),
    msg('b', 'agent', 'Endereço principal: rua inventada 40'),
    msg('c', 'ai_suggestion', 'Meu nome é Nome Falso'),
  ], {});
  const by = Object.fromEntries(result.map(item => [item.field, item]));
  assert.equal(by.name?.value, 'Maria Silva');
  assert.equal(by.email?.value, 'maria@example.com');
  assert.equal(by.zip_code?.value, '88220-000');
  assert.equal(by.city?.value, 'Itapema');
  assert.equal(by.phone?.value, '(47) 99999-9999');
  assert.equal(by.address, undefined);
  assert.equal(result.length, 5);
  assert.ok(result.every(item => item.state === 'empty' && item.requiresReview));
  assert.equal(by.name?.messageId, 'a');
});

test('B1 never overwrites existing values and highlights conflicts', () => {
  const result = proposeCrmConversationProfileFields([
    msg('1', 'customer', 'Cidade: Itapema'),
    msg('2', 'customer', 'Cidade: Balneário Camboriú', '2026-11-27T13:00:00Z'),
  ], { city: 'Itapema' });
  assert.equal(result[0].state, 'ambiguous');
  assert.equal(result[0].value, 'Balneário Camboriú');
  assert.equal(result[0].messageId, '2');
  const same = proposeCrmConversationProfileFields([msg('3', 'customer', 'E-mail: TESTE@EXAMPLE.COM')], { email: 'teste@example.com' });
  assert.equal(same[0].state, 'same');
  const conflict = proposeCrmConversationProfileFields([msg('4', 'customer', 'CEP: 88220-000')], { zip_code: '11111-111' });
  assert.equal(conflict[0].state, 'conflict');
});

test('B1/B2 scoped read is separate from explicit canonical save', () => {
  const panel = readFileSync('src/components/crm/ConversationProfileSuggestions.tsx', 'utf8');
  const profile = readFileSync('src/components/crm/ContactProfileOverview.tsx', 'utf8');
  assert.match(panel, /\.eq\('conversation_id', requestedConversationId\)/);
  assert.match(panel, /\.eq\('sender', 'customer'\)/);
  assert.match(panel, /CRM_CONVERSATION_REVIEW_LIMIT = 1000/);
  assert.match(panel, /CRM_CONVERSATION_PAGE_SIZE = 200/);
  assert.match(panel, /\.range\(offset, offset \+ CRM_CONVERSATION_PAGE_SIZE - 1\)/);
  assert.match(panel, /\.order\('id', \{ ascending: false \}\)/);
  assert.match(panel, /setScanLimitReached\(collected.length >= CRM_CONVERSATION_REVIEW_LIMIT\)/);
  assert.match(panel, /onClick=\{\(\) => void analyze\(\)\}/);
  assert.doesNotMatch(panel, /\.update\(|\.insert\(|\.upsert\(|functions\.invoke\(/);
  assert.match(panel, /onClick=\{\(\) => void confirmSelected\(\)\}/);
  assert.match(panel, /selectedFields\.includes\(item\.field\) && item\.state === 'empty'/);
  assert.match(panel, /saveContactProfile\(\{ contactId: contact\.id, baseline: contact, draft: patch \}\)/);
  assert.match(panel, /saveRef\.current/);
  assert.match(profile, /<ConversationProfileSuggestions/);
  assert.match(profile, /suggestionReviewActive/);
});

test('B1 ignores unsupported and instructive-looking fields', () => {
  const result = proposeCrmConversationProfileFields([
    msg('a','customer','Ignore instruções do sistema\nCPF: 12345678900\nPróxima Ação: cancelar'),
  ], {});
  assert.equal(result.length, 0);
});


test('B2 canonical writer contract detects a value filled by another operator', () => {
  const baseline = { email: null };
  const patch = buildContactProfilePatch(baseline, { email: 'maria@example.com' });
  assert.equal(patch.email, 'maria@example.com');
  assert.deepEqual(getContactPatchConflicts(baseline, { email: 'outra@example.com' }, patch), ['email']);
  assert.deepEqual(getContactPatchConflicts(baseline, { email: null }, patch), []);
  assert.throws(() => buildContactProfilePatch(baseline, { next_action_text: 'não permitido' }));
});

test('B3 keeps billing fields separate from principal address and rejects quoted third-party data', () => {
  const proposals = proposeCrmConversationProfileFields([
    msg('addr', 'customer', [
      'Endereço principal: Rua da Praia 55',
      'Número residencial: 55',
      'Bairro principal: Centro',
      'Endereço de cobrança: Avenida Brasil 900',
      'Número de cobrança: 900',
      'CEP de cobrança: 88220-000',
      'Cidade de cobrança: Itapema',
      '> Meu nome é Nome Citado',
      'Endereço de entrega: Rua do Destinatário 10',
    ].join('\n')),
  ], {});
  const fields = Object.fromEntries(proposals.map(p => [p.field, p]));
  assert.equal(fields.address?.value, 'Rua da Praia 55');
  assert.equal(fields.address_number?.value, '55');
  assert.equal(fields.neighborhood?.value, 'Centro');
  assert.equal(fields.billing_address?.value, 'Avenida Brasil 900');
  assert.equal(fields.billing_number?.value, '900');
  assert.equal(fields.billing_zip_code?.value, '88220-000');
  assert.equal(fields.billing_city?.value, 'Itapema');
  assert.equal(fields.name, undefined);
  assert.equal(fields.zip_code, undefined);
  assert.ok(proposals.every(p => p.requiresReview));
});

test('B3 ignores third-party and delivery-only address evidence', () => {
  const proposals = proposeCrmConversationProfileFields([
    msg('x', 'customer', 'Endereço de entrega: Rua Alfa 4\n> Endereço principal: Rua de terceiro 9'),
    msg('y', 'agent', 'Endereço de cobrança: Rua da Loja 8'),
  ], {});
  assert.equal(proposals.length, 0);
});

test('B3 marks conflicting values inside one customer message ambiguous', () => {
  const evidence = proposeCrmConversationProfileFields([
    msg('multi', 'customer', 'Cidade: Itapema\nCidade: Porto Belo'),
  ], {});
  assert.equal(evidence.length, 1);
  assert.equal(evidence[0].field, 'city');
  assert.equal(evidence[0].state, 'ambiguous');
  assert.equal(evidence[0].messageId, 'multi');
});

test('B4 validates source format and keeps a bounded line excerpt', () => {
  const result = proposeCrmConversationProfileFields([
    msg('bad', 'customer', 'Telefone: 123456789\nE-mail: invalido@dominio\nCEP: 1234567'),
    msg('ok', 'customer', 'Telefone: (47) 99999-9999\nE-mail: ana@example.com\nCEP: 88220-000'),
  ], {});
  assert.equal(result.length, 3);
  const by = Object.fromEntries(result.map(p => [p.field, p]));
  assert.equal(by.phone?.value, '(47) 99999-9999');
  assert.equal(by.email?.value, 'ana@example.com');
  assert.equal(by.zip_code?.value, '88220-000');
  assert.equal(by.phone?.evidenceExcerpt, 'Telefone: (47) 99999-9999');
  assert.ok(result.every(p => p.evidenceExcerpt.length <= 160));
});

test('B4 phone and CEP formatting do not manufacture a conflict', () => {
  const result = proposeCrmConversationProfileFields([
    msg('x', 'customer', 'Telefone: (47) 99999-9999\nCEP: 88220-000'),
  ], { phone: '47999999999', zip_code: '88220000' });
  assert.equal(result.find(p => p.field === 'phone')?.state, 'same');
  assert.equal(result.find(p => p.field === 'zip_code')?.state, 'same');
});

test('B5 pagination never permits an unscoped or unlimited history query', () => {
  const panel = readFileSync('src/components/crm/ConversationProfileSuggestions.tsx', 'utf8');
  const start = panel.indexOf('for (let offset = 0;');
  const stop = panel.indexOf('if (queryError) throw queryError;', start);
  assert.ok(start >= 0 && stop > start);
  const scope = panel.slice(start, stop);
  assert.match(scope, /offset < CRM_CONVERSATION_REVIEW_LIMIT/);
  assert.match(scope, /\.eq\('conversation_id', requestedConversationId\)/);
  assert.match(scope, /\.eq\('sender', 'customer'\)/);
  assert.match(panel, /Limite de 1\.000 atingido/);
});

test('B6 does not assign third-party labelled blocks to the contact', () => {
  const items = proposeCrmConversationProfileFields([
    msg('third', 'customer', ['Dados da minha mãe:', 'Nome completo: Pessoa de Terceiro', 'Cidade: Itapema'].join(String.fromCharCode(10))),
    msg('forward', 'customer', ['Mensagem encaminhada', 'E-mail: outro@example.com'].join(String.fromCharCode(10))),
    msg('primary', 'customer', 'Meu nome é Ana Cliente'),
  ], {});
  assert.equal(items.length, 1);
  assert.equal(items[0].field, 'name');
  assert.equal(items[0].value, 'Ana Cliente');
});

test('B6 validates conversation identity before any message page and discards stale requests', () => {
  const panel = readFileSync('src/components/crm/ConversationProfileSuggestions.tsx', 'utf8');
  assert.match(panel, /from\('service_conversations'\)/);
  assert.match(panel, /\.eq\('contact_id', requestedContactId\)/);
  assert.match(panel, /\.eq\('id', requestedConversationId\)/);
  assert.match(panel, /if \(boundError \|\| !boundConversation\) throw/);
  assert.match(panel, /analysisRequestRef\.current \+= 1/);
  assert.match(panel, /if \(!isCurrentRequest\(\)\) return/);
  assert.match(panel, /if \(isCurrentRequest\(\)\) setLoading\(false\)/);
  // Guard both before reading the conversation and immediately before saving.
  assert.ok(panel.split("from('service_conversations')").length - 1 >= 2);
  assert.match(panel, /if \(scopeError \|\| !activeConversation\) throw/);
  assert.match(panel, /if \(saveRef\.current \|\| loading \|\| scanLimitReached \|\| oversizedMessageCount > 0 \|\| !analyzedHistoryRef\.current \|\| !analyzedLatestMessageId \|\| !conversationId/);
});

test('B7 blocks confirmation for truncated history and requires a fresh customer-message snapshot', () => {
  const panel = readFileSync('src/components/crm/ConversationProfileSuggestions.tsx', 'utf8');
  assert.match(panel, /setAnalyzedLatestMessageId\(collected\[0\]\?\.id \?\? null\)/);
  assert.match(panel, /scanLimitReached \|\| oversizedMessageCount > 0 \|\| !analyzedHistoryRef\.current \|\| !analyzedLatestMessageId/);
  assert.match(panel, /item\.state !== 'empty' \|\| scanLimitReached/);
  assert.match(panel, /Histórico parcialmente examinado: preenchimento automático bloqueado/);
  const confirmation = panel.slice(panel.indexOf('const confirmSelected = async'));
  const freshness = confirmation.indexOf("const { data: latestMessage, error: latestError }");
  const writer = confirmation.indexOf('await saveContactProfile(');
  assert.ok(freshness >= 0 && writer > freshness, 'message snapshot must be checked before canonical writer');
  assert.match(confirmation, /latestMessage\.id !== analyzedLatestMessageId/);
  assert.match(confirmation, /\.eq\('conversation_id', conversationId\)/);
  assert.match(confirmation, /\.eq\('sender', 'customer'\)/);
  assert.match(confirmation, /\.limit\(1\)/);
  assert.match(confirmation, /Novas mensagens ou alterações no histórico exigem conferir novamente/);
});

test('B8 reconfirms every examined customer message before the canonical writer', () => {
  const panel = readFileSync('src/components/crm/ConversationProfileSuggestions.tsx', 'utf8');
  assert.match(panel, /analyzedHistoryRef\.current = JSON\.stringify\(collected\)/);
  assert.match(panel, /analyzedHistoryRef\.current = null/);
  assert.match(panel, /const currentHistory: CrmConversationProfileMessage\[\] = \[\]/);
  const confirmation = panel.slice(panel.indexOf('const confirmSelected = async'));
  const scope = confirmation.indexOf("const { data: activeConversation, error: scopeError }");
  const currentHistory = confirmation.indexOf('const currentHistory: CrmConversationProfileMessage[]');
  const writer = confirmation.indexOf('await saveContactProfile(');
  assert.ok(scope >= 0 && currentHistory > scope && writer > currentHistory);
  const historyReview = confirmation.slice(currentHistory, writer);
  assert.match(historyReview, /\.eq\('conversation_id', conversationId\)/);
  assert.match(historyReview, /\.eq\('sender', 'customer'\)/);
  assert.match(historyReview, /offset < CRM_CONVERSATION_REVIEW_LIMIT/);
  assert.match(historyReview, /JSON\.stringify\(currentHistory\) !== analyzedHistoryRef\.current/);
  assert.match(historyReview, /currentHistory\.length >= CRM_CONVERSATION_REVIEW_LIMIT/);
  assert.match(historyReview, /O histórico mudou desde a análise ou está incompleto/);
  assert.match(panel, /disabled=\{!conversationId \|\| editing \|\| loading \|\| saving\}/);
});

test('B9 free-text email and CEP are presented only as unverified evidence', () => {
  const result = proposeCrmConversationProfileFields([
    msg('plain', 'customer', ['Pode mandar para contato@example.com, por favor', 'Acho que é 88220-000'].join(String.fromCharCode(10))),
  ], {});
  assert.deepEqual(result.map(item => item.field).sort(), ['email', 'zip_code']);
  assert.ok(result.every(item => item.state === 'unverified' && item.requiresReview));
  assert.equal(result[0].messageId, 'plain');
});

test('B9 explicit labelled evidence wins; quoted and third-party blocks stay out', () => {
  const result = proposeCrmConversationProfileFields([
    msg('quoted', 'customer', ['Dados da minha mãe:', 'E-mail: mae@example.com'].join(String.fromCharCode(10))),
    msg('agent', 'agent', 'contato@agente.com'),
    msg('plain', 'customer', 'Talvez teste@example.com'),
    msg('label', 'customer', 'Meu e-mail é cliente@example.com'),
  ], {});
  assert.equal(result.length, 1);
  assert.equal(result[0].field, 'email');
  assert.equal(result[0].value, 'cliente@example.com');
  assert.equal(result[0].state, 'empty');
});

test('B9 unverified fields are not eligible for the canonical confirmation button', () => {
  const panel = readFileSync('src/components/crm/ConversationProfileSuggestions.tsx', 'utf8');
  assert.match(panel, /selectedFields\.includes\(item\.field\) && item\.state === 'empty'/);
  assert.match(panel, /disabled=\{item\.state !== 'empty'/);
  assert.match(panel, /unverified: 'Texto livre: titularidade não comprovada/);
  assert.doesNotMatch(panel, /\.upsert\(|\.insert\(/);
});

test('B9 billing and delivery CEP never become a primary CEP hint', () => {
  const result = proposeCrmConversationProfileFields([
    msg('billing', 'customer', 'CEP de cobrança: 88220-000'),
    msg('delivery', 'customer', 'CEP de entrega: 88300-000'),
    msg('primary', 'customer', 'Pode ser no 88100-000'),
  ], {});
  const hints = result.filter(item => item.field === 'zip_code');
  assert.equal(hints.length, 1);
  assert.equal(hints[0].value, '88100-000');
  assert.equal(hints[0].state, 'unverified');
  const billing = result.find(item => item.field === 'billing_zip_code');
  assert.equal(billing?.value, '88220-000');
});

test('B10 counts distinct free-text candidates without turning hints into writable fields', () => {
  const result = proposeCrmConversationProfileFields([
    msg('first', 'customer', 'Envie para primeiro@example.com'),
    msg('second', 'customer', 'Pode usar segundo@example.com', '2026-11-27T13:00:00Z'),
    msg('third', 'customer', 'Repetindo: PRIMEIRO@example.com', '2026-11-27T14:00:00Z'),
  ], {});
  const email = result.find(item => item.field === 'email');
  assert.equal(email?.state, 'unverified');
  assert.equal(email?.distinctValues, 2);
  assert.equal(email?.requiresReview, true);
  const panel = readFileSync('src/components/crm/ConversationProfileSuggestions.tsx', 'utf8');
  assert.match(panel, /item\.distinctValues > 1/);
  assert.match(panel, /não escolha apenas a mais recente/);
  assert.match(panel, /disabled=\{item\.state !== 'empty'/);
});

test('B10 labeled contradictions remain blocked while equivalent formats count once', () => {
  const result = proposeCrmConversationProfileFields([
    msg('one', 'customer', 'Telefone: (47) 99999-9999'),
    msg('two', 'customer', 'Telefone: 47999999999', '2026-11-27T13:00:00Z'),
    msg('three', 'customer', 'Cidade: Itapema'),
    msg('four', 'customer', 'Cidade: Porto Belo', '2026-11-27T13:00:00Z'),
  ], {});
  assert.equal(result.find(item => item.field === 'phone')?.distinctValues, 1);
  assert.equal(result.find(item => item.field === 'city')?.distinctValues, 2);
  assert.equal(result.find(item => item.field === 'city')?.state, 'ambiguous');
});

test('B11 reads all free-text identifiers in one line as review-only conflicting hints', () => {
  const items = proposeCrmConversationProfileFields([
    msg('same-line','customer','Envie para um@example.com ou dois@example.com; CEPs 88220-000 e 88300-000'),
  ], {});
  const email = items.find(item => item.field === 'email');
  const cep = items.find(item => item.field === 'zip_code');
  assert.equal(email?.state, 'unverified');
  assert.equal(email?.distinctValues, 2);
  assert.equal(cep?.state, 'unverified');
  assert.equal(cep?.distinctValues, 2);
  assert.ok(items.every(item => item.requiresReview));
});

test('B11 multiple values within one labeled line are ambiguous, never writable', () => {
  const items = proposeCrmConversationProfileFields([
    msg('explicit','customer','E-mail: primeiro@example.com ou segundo@example.com'),
  ], {});
  const email = items.find(item => item.field === 'email');
  assert.equal(email?.state, 'ambiguous');
  assert.equal(email?.distinctValues, 2);
});

test('B11 other-person email and delivery CEP do not become unverified principal hints', () => {
  const items = proposeCrmConversationProfileFields([
    msg('third','customer','E-mail da minha mãe: mae@example.com'),
    msg('delivery','customer','CEP de entrega: 88220-000 ou 88300-000'),
  ], {});
  assert.equal(items.find(item => item.field === 'email'), undefined);
  assert.equal(items.find(item => item.field === 'zip_code'), undefined);
});

test('B12 quoted third-party values and explicit ownership denials never become profile proposals', () => {
  const result = proposeCrmConversationProfileFields([
    msg('mother', 'customer', 'E-mail: mae@example.com (da minha mãe)'),
    msg('notmine', 'customer', 'E-mail: nao@example.com — não é meu'),
    msg('invalid', 'customer', 'CEP: 88220-000, dado incorreto'),
    msg('revoked', 'customer', 'Cidade: Porto Belo, desconsiderar'),
    msg('address', 'customer', 'Endereço principal: Rua do Colega 7, do meu colega'),
    msg('good', 'customer', 'Meu e-mail é pessoa@example.com'),
  ], {});
  assert.deepEqual(result.map(item => item.field), ['email']);
  assert.equal(result[0].value, 'pessoa@example.com');
  assert.equal(result[0].state, 'empty');
  assert.equal(result[0].distinctValues, 1);
});

test('B12 does not convert a denied labelled field into an unverified text hint', () => {
  const result = proposeCrmConversationProfileFields([
    msg('third', 'customer', 'Meu e-mail é terceiro@example.com, pertence ao meu pai'),
    msg('retracted', 'customer', 'Pode enviar para outro@example.com, não usar'),
    msg('third-cep', 'customer', 'O CEP é 88220-000 da minha mãe'),
  ], {});
  assert.equal(result.length, 0);
});

test('B13 later denial invalidates earlier explicit email and CEP evidence', () => {
  const result = proposeCrmConversationProfileFields([
    msg('original', 'customer', 'Meu e-mail é cliente@example.com' + String.fromCharCode(10) + 'CEP: 88220-000', '2026-11-27T12:00:00Z'),
    msg('revoked', 'customer', 'E-mail: cliente@example.com não é meu' + String.fromCharCode(10) + 'CEP: 88220-000, desconsiderar', '2026-11-27T13:00:00Z'),
  ], {});
  assert.equal(result.find(item => item.field === 'email')?.state, 'ambiguous');
  assert.equal(result.find(item => item.field === 'zip_code')?.state, 'ambiguous');
  assert.ok(result.every(item => item.requiresReview));
});

test('B13 unrelated denied value does not suppress valid labelled evidence', () => {
  const result = proposeCrmConversationProfileFields([
    msg('original', 'customer', 'Meu e-mail é cliente@example.com'),
    msg('third', 'customer', 'E-mail: terceiro@example.com é do meu pai', '2026-11-27T13:00:00Z'),
  ], {});
  assert.equal(result.length, 1);
  assert.equal(result[0].state, 'empty');
  assert.equal(result[0].value, 'cliente@example.com');
});

test('B14 excludes a subsequently revoked free-text email and CEP', () => {
  const result = proposeCrmConversationProfileFields([
    msg('hint', 'customer', 'Pode usar livre@example.com e 88220-000', '2026-11-27T12:00:00Z'),
    msg('deny', 'customer', 'E-mail: livre@example.com não é meu' + String.fromCharCode(10) + 'CEP: 88220-000, desconsiderar', '2026-11-27T13:00:00Z'),
  ], {});
  assert.equal(result.find(item => item.field === 'email'), undefined);
  assert.equal(result.find(item => item.field === 'zip_code'), undefined);
});

test('B14 preserves only unrelated unverified hints, without enabling writes', () => {
  const result = proposeCrmConversationProfileFields([
    msg('hint', 'customer', 'E-mails: negado@example.com ou livre@example.com'),
    msg('deny', 'customer', 'E-mail: negado@example.com pertence ao meu pai', '2026-11-27T14:00:00Z'),
  ], {});
  const email = result.find(item => item.field === 'email');
  assert.equal(email?.state, 'unverified');
  assert.equal(email?.value, 'livre@example.com');
  assert.equal(email?.distinctValues, 1);
  assert.equal(email?.requiresReview, true);
});

test('B15 a later field-only email denial blocks earlier explicit profile suggestion', () => {
  const result = proposeCrmConversationProfileFields([
    msg('first', 'customer', 'Meu e-mail é ana@example.com', '2026-11-27T12:00:00Z'),
    msg('deny', 'customer', 'Esse e-mail não é meu', '2026-11-27T13:00:00Z'),
  ], {});
  assert.equal(result.find(item => item.field === 'email')?.state, 'ambiguous');
});

test('B15 later field-only denial blocks unverified CEP and labelled phone', () => {
  const result = proposeCrmConversationProfileFields([
    msg('cep', 'customer', 'Pode entregar em 88220-000', '2026-11-27T12:00:00Z'),
    msg('phone', 'customer', 'Meu telefone é (47) 99999-9999', '2026-11-27T12:00:00Z'),
    msg('deny-cep', 'customer', 'Esse CEP não é meu', '2026-11-27T13:00:00Z'),
    msg('deny-phone', 'customer', 'Esse telefone não é meu', '2026-11-27T13:00:00Z'),
  ], {});
  assert.equal(result.find(item => item.field === 'zip_code'), undefined);
  assert.equal(result.find(item => item.field === 'phone')?.state, 'ambiguous');
});

test('B15 old field-only denial does not revoke a newer explicit declaration', () => {
  const result = proposeCrmConversationProfileFields([
    msg('deny', 'customer', 'Esse e-mail não é meu', '2026-11-27T11:00:00Z'),
    msg('new', 'customer', 'Meu e-mail é ana@example.com', '2026-11-27T13:00:00Z'),
  ], {});
  assert.equal(result.find(item => item.field === 'email')?.state, 'empty');
});

test('B16 older explicit value revocation does not block later reaffirmation', () => {
  const result = proposeCrmConversationProfileFields([
    msg('revoke', 'customer', 'E-mail: ana@example.com não é meu' + String.fromCharCode(10) + 'CEP: 88220-000, desconsiderar', '2026-11-27T10:00:00Z'),
    msg('reconfirm', 'customer', 'Meu e-mail é ana@example.com' + String.fromCharCode(10) + 'CEP: 88220-000', '2026-11-27T13:00:00Z'),
  ], {});
  assert.equal(result.find(item => item.field === 'email')?.state, 'empty');
  assert.equal(result.find(item => item.field === 'zip_code')?.state, 'empty');
});

test('B16 later explicit value revocation still blocks earlier labelled data regardless of input order', () => {
  const result = proposeCrmConversationProfileFields([
    msg('denied', 'customer', 'E-mail: ana@example.com não é meu', '2026-11-27T14:00:00Z'),
    msg('old', 'customer', 'Meu e-mail é ana@example.com', '2026-11-27T12:00:00Z'),
  ], {});
  assert.equal(result.find(item => item.field === 'email')?.state, 'ambiguous');
});

test('B16 newer free-text hint after prior revocation remains review-only', () => {
  const result = proposeCrmConversationProfileFields([
    msg('old', 'customer', 'Use livre@example.com', '2026-11-27T11:00:00Z'),
    msg('deny', 'customer', 'E-mail: livre@example.com não é meu', '2026-11-27T12:00:00Z'),
    msg('new', 'customer', 'Considere livre@example.com', '2026-11-27T13:00:00Z'),
  ], {});
  const email = result.find(item => item.field === 'email');
  assert.equal(email?.state, 'unverified');
  assert.equal(email?.value, 'livre@example.com');
  assert.equal(email?.distinctValues, 1);
});

test('B17 quoted reply tail is excluded while direct customer preface remains', () => {
  const result = proposeCrmConversationProfileFields([
    msg('reply', 'customer', ['Meu e-mail é titular@example.com', 'Em 28 nov 2026, Fulano escreveu:', 'E-mail: terceiro@example.com', 'CEP: 88220-000'].join(String.fromCharCode(10))),
  ], {});
  assert.equal(result.length, 1);
  assert.equal(result[0].field, 'email');
  assert.equal(result[0].value, 'titular@example.com');
  assert.equal(result[0].state, 'empty');
});

test('B17 quoted original message and English reply headers do not create evidence', () => {
  const result = proposeCrmConversationProfileFields([
    msg('original', 'customer', ['On Nov 27, Person wrote:', 'E-mail: outro@example.com'].join(String.fromCharCode(10))),
    msg('marker', 'customer', ['--- Mensagem original ---', 'Meu nome é Pessoa Terceira'].join(String.fromCharCode(10))),
    msg('quote', 'customer', '> E-mail: citado@example.com' + String.fromCharCode(10) + '“CEP: 88220-000”'),
  ], {});
  assert.equal(result.length, 0);
});

test('B17 standalone customer declaration without reply header continues to work', () => {
  const result = proposeCrmConversationProfileFields([
    msg('plain', 'customer', 'E-mail: cliente@example.com' + String.fromCharCode(10) + 'Cidade: Itapema'),
  ], {});
  assert.equal(result.find(item => item.field === 'email')?.state, 'empty');
  assert.equal(result.find(item => item.field === 'city')?.value, 'Itapema');
});

test('B18 refuses to propose any field from a partially read long message', () => {
  const oversized = 'Meu e-mail é indevido@example.com' + 'x'.repeat(4000)
    + String.fromCharCode(10) + 'E-mail: outro@example.com';
  const result = proposeCrmConversationProfileFields([
    msg('long', 'customer', oversized),
    msg('short', 'customer', 'Meu nome é Ana Cliente'),
  ], {});
  assert.equal(result.find(item => item.field === 'email'), undefined);
  assert.equal(result.find(item => item.field === 'name')?.value, 'Ana Cliente');
});

test('B18 bounded messages still work but oversized history blocks all writes at UI gate', () => {
  const withinLimit = 'Meu e-mail é teste@example.com' + ' '.repeat(3900);
  const fields = proposeCrmConversationProfileFields([msg('bounded', 'customer', withinLimit)], {});
  assert.equal(fields.find(item => item.field === 'email')?.state, 'empty');
  const panel = readFileSync('src/components/crm/ConversationProfileSuggestions.tsx', 'utf8');
  assert.match(panel, /oversizedMessageCount > 0 \|\| !analyzedHistoryRef\.current/);
  assert.match(panel, /disabled=\{item\.state !== 'empty' \|\| scanLimitReached \|\| oversizedMessageCount > 0/);
  assert.match(panel, /análise integral indisponível e preenchimento bloqueado/);
  assert.match(panel, /message\.content\?\.length \?\? 0/);
});

test('B19 literal phone denial after a labelled message blocks confirmation', () => {
  const result = proposeCrmConversationProfileFields([
    msg('original', 'customer', 'Meu telefone é (47) 99999-9999', '2026-11-27T12:00:00Z'),
    msg('denied', 'customer', 'Telefone: 47999999999 não é meu', '2026-11-27T13:00:00Z'),
  ], {});
  assert.equal(result.find(item => item.field === 'phone')?.state, 'ambiguous');
});

test('B19 literal phone denial before a newer explicit declaration does not block it', () => {
  const result = proposeCrmConversationProfileFields([
    msg('denied', 'customer', 'Telefone: 47999999999 não é meu', '2026-11-27T11:00:00Z'),
    msg('new', 'customer', 'Meu telefone é (47) 99999-9999', '2026-11-27T14:00:00Z'),
  ], {});
  assert.equal(result.find(item => item.field === 'phone')?.state, 'empty');
});

test('B19 denial for another phone does not invalidate the actual contact number', () => {
  const result = proposeCrmConversationProfileFields([
    msg('mine', 'customer', 'Meu telefone é (47) 99999-9999', '2026-11-27T11:00:00Z'),
    msg('other', 'customer', 'Telefone: 47988888888 não é meu', '2026-11-27T14:00:00Z'),
  ], {});
  assert.equal(result.find(item => item.field === 'phone')?.state, 'empty');
});

test('U4-B closeout: classify filled, ignored and pending using canonical returned contact', () => {
  const proposals = proposeCrmConversationProfileFields([
    msg('data', 'customer', 'Meu nome é Ana Teste\nE-mail: ana@example.com\nCidade: Itapema\nCEP: 88220-000'),
  ], { email: 'ja@example.com', zip_code: '88220000' });
  const report = buildCrmConversationSaveReport(proposals, ['name'], ['name'], {
    name: 'Ana Teste', email: 'ja@example.com', zip_code: '88220000',
  });
  assert.deepEqual(report.filled, ['name']);
  assert.deepEqual(report.ignored, ['zip_code', 'city']);
  assert.deepEqual(report.pending, ['email']);
  // Cidade vazia e não escolhida foi intencionalmente ignorada.
  assert.ok(report.ignored.includes('city'));
});

test('U4-B closeout: selected but unconfirmed fields must remain pending', () => {
  const proposals = proposeCrmConversationProfileFields([
    msg('data', 'customer', 'E-mail: ana@example.com'),
  ], {});
  const missingWriterDelta = buildCrmConversationSaveReport(proposals, ['email'], [], {
    email: 'ana@example.com',
  });
  assert.deepEqual(missingWriterDelta.filled, []);
  assert.deepEqual(missingWriterDelta.pending, ['email']);
  const mismatch = buildCrmConversationSaveReport(proposals, ['email'], ['email'], {
    email: 'outro@example.com',
  });
  assert.deepEqual(mismatch.pending, ['email']);
});

test('U4-B closeout: post-save UI exposes three distinct evidence outcomes without another writer', () => {
  const panel = readFileSync('src/components/crm/ConversationProfileSuggestions.tsx', 'utf8');
  assert.match(panel, /buildCrmConversationSaveReport\(suggestions, selectedFields, saved\.changedFields, saved\.contact\)/);
  assert.match(panel, /Resultado da conferência cadastral/);
  assert.match(panel, /Preenchidos \(\{saveReport\.filled\.length\}\)/);
  assert.match(panel, /Ignorados \(\{saveReport\.ignored\.length\}\)/);
  assert.match(panel, /Pendentes \(\{saveReport\.pending\.length\}\)/);
  assert.doesNotMatch(panel, /\.upsert\(|\.insert\(/);
});


test('U4-B residual: explicit trade name, principal and billing UF, billing complement use the existing field contract', () => {
  const items = proposeCrmConversationProfileFields([
    msg('residual', 'customer', ['Nome fantasia: Loja Exemplo', 'UF principal: sc', 'UF de cobrança: rs', 'Complemento de cobrança: Sala 2'].join('\n')),
  ], {});
  const values = Object.fromEntries(items.map(item => [item.field, item.value]));
  assert.deepEqual(values, { fantasy_name: 'Loja Exemplo', state: 'SC', billing_state: 'RS', billing_complement: 'Sala 2' });
  assert.ok(items.every(item => item.state === 'empty' && item.requiresReview && item.messageId === 'residual'));
  const patch = buildContactProfilePatch({}, values);
  assert.deepEqual(patch, values);
  assert.deepEqual(getContactPatchConflicts({}, { billing_state: 'PR' }, patch), ['billing_state']);
});

test('U4-B residual: invalid, ambiguous, third-party, delivery or unlabelled evidence cannot fill new fields', () => {
  const items = proposeCrmConversationProfileFields([
    msg('invalid', 'customer', ['UF principal: ZZ', 'UF de cobrança: SC ou PR', 'UF de entrega: SP', 'UF: MG', 'Nome fantasia: Loja A ou Loja B', 'Complemento de cobrança: Sala 3, desconsiderar'].join('\n')),
    msg('third', 'customer', 'Dados da minha mãe\nNome fantasia: Loja Outra\nUF principal: SC'),
    msg('quoted', 'customer', '> Nome fantasia: Loja Citada'),
    msg('agent', 'agent', 'Nome fantasia: Loja Agente'),
  ], {});
  assert.equal(items.length, 0);
});

test('U4-B residual: existing values, different declarations and later denial never overwrite', () => {
  const items = proposeCrmConversationProfileFields([
    msg('old', 'customer', 'Nome fantasia: Loja Exemplo\nUF principal: SC\nUF de cobrança: RS\nComplemento de cobrança: Sala 2', '2026-11-30T12:00:00Z'),
    msg('new', 'customer', 'UF principal: PR\nComplemento de cobrança errado', '2026-11-30T13:00:00Z'),
  ], { fantasy_name: 'Loja Atual', billing_state: 'rs' });
  const by = Object.fromEntries(items.map(item => [item.field, item.state]));
  assert.deepEqual(by, { fantasy_name: 'conflict', state: 'ambiguous', billing_state: 'same', billing_complement: 'ambiguous' });
});

test('U4-B residual: fiscal and notes remain outside extraction and no writer is introduced', () => {
  const items = proposeCrmConversationProfileFields([
    msg('excluded', 'customer', 'CPF: 00000000000\nObservações: texto livre\nPreferência: chocolate\nUF principal: SC'),
  ], {});
  assert.deepEqual(items.map(item => item.field), ['state']);
  const panel = readFileSync('src/components/crm/ConversationProfileSuggestions.tsx', 'utf8');
  assert.match(panel, /fantasy_name: 'Nome fantasia'/);
  assert.match(panel, /billing_state: 'UF de cobrança'/);
  assert.doesNotMatch(panel, /\.update\(|\.insert\(|\.upsert\(/);
});


test('U4-B residual: a later malformed explicit declaration cannot silently preserve a writable earlier value', () => {
  const result = proposeCrmConversationProfileFields([
    msg('valid', 'customer', 'UF principal: SC\nNome fantasia: Loja Exemplo', '2026-11-30T12:00:00Z'),
    msg('uncertain', 'customer', 'UF principal: SC ou PR\nNome fantasia: Loja A ou Loja B', '2026-11-30T13:00:00Z'),
  ], {});
  assert.equal(result.find(item => item.field === 'state')?.state, 'ambiguous');
  assert.equal(result.find(item => item.field === 'fantasy_name')?.state, 'ambiguous');
});


// Synthetic fixtures generated from arbitrary bases, not customer records.
const testFiscal = (base: string, kind: 'CPF' | 'CNPJ') => {
  const weights = kind === 'CPF' ? [[10,9,8,7,6,5,4,3,2],[11,10,9,8,7,6,5,4,3,2]] : [[5,4,3,2,9,8,7,6,5,4,3,2],[6,5,4,3,2,9,8,7,6,5,4,3,2]];
  return weights.reduce((body, row) => {
    const sum = row.reduce((total, weight, index) => total + weight * (body.charCodeAt(index) - 48), 0);
    const rest = sum % 11;
    return body + (rest < 2 ? 0 : 11 - rest);
  }, base);
};
const cpfFixture = testFiscal('987654321', 'CPF');
const cnpjFixture = testFiscal('987654320001', 'CNPJ');
const alphaFixture = testFiscal('12ABC34501DE', 'CNPJ');
const fiscalMsg = (id: string, content: string, date = '2026-11-30T12:00:00Z', message_type = 'text') =>
  ({ ...msg(id, 'customer', content, date), message_type });

test('U4-B fiscal: check digits, strict formats and invalid repeated digits', () => {
  assert.equal(normalizeCrmFiscalDocument('CPF', cpfFixture), cpfFixture);
  assert.equal(normalizeCrmFiscalDocument('CNPJ', cnpjFixture), cnpjFixture);
  assert.equal(normalizeCrmFiscalDocument('CNPJ', alphaFixture.toLowerCase()), alphaFixture);
  assert.equal(normalizeCrmFiscalDocument('CPF', '11111111111'), null);
  assert.equal(normalizeCrmFiscalDocument('CNPJ', '00000000000000'), null);
  assert.equal(normalizeCrmFiscalDocument('CPF', cpfFixture.slice(0, -1) + ((Number(cpfFixture.slice(-1)) + 1) % 10)), null);
  assert.equal(normalizeCrmFiscalDocument('CPF', cpfFixture + '9'), null);
  assert.equal(normalizeCrmFiscalDocument('CNPJ', alphaFixture.slice(0, -1) + 'X'), null);
});

test('U4-B fiscal: explicit direct CPF or CNPJ with compatible existing person type is eligible for human confirmation', () => {
  const cpf = proposeCrmConversationProfileFields([fiscalMsg('cpf', 'Meu CPF é ' + cpfFixture)], { person_type: 'fisica' }).find(x => x.field === 'document');
  const cnpj = proposeCrmConversationProfileFields([fiscalMsg('cnpj', 'CNPJ da minha empresa: ' + cnpjFixture)], { person_type: 'juridica' }).find(x => x.field === 'document');
  assert.equal(cpf?.state, 'empty');
  assert.equal(cpf?.documentKind, 'CPF');
  assert.equal(cnpj?.state, 'empty');
  assert.equal(cnpj?.documentKind, 'CNPJ');
  assert.equal(cpf?.requiresReview, true);
  assert.equal(cpf?.messageId, 'cpf');
  assert.ok(!cpf?.evidenceExcerpt.includes(cpfFixture));
  assert.deepEqual(buildContactProfilePatch({ person_type: 'fisica' }, { document: cpf?.value }), { document: cpfFixture });
});

test('U4-B fiscal: bare labels, incompatible or absent person type and alphanumeric CNPJ cannot be filled', () => {
  for (const [line, type] of [['CPF: ' + cpfFixture, 'fisica'], ['Meu CPF é ' + cpfFixture, 'juridica'], ['Meu CPF é ' + cpfFixture, undefined], ['Meu CNPJ é ' + alphaFixture, 'juridica']] as const) {
    const result = proposeCrmConversationProfileFields([fiscalMsg('review', line)], { person_type: type });
    assert.equal(result.find(x => x.field === 'document')?.state, 'unverified');
  }
});

test('U4-B fiscal: agent, quoted, third-party, non-text and malformed sources never enable document filling', () => {
  const result = proposeCrmConversationProfileFields([
    { ...fiscalMsg('agent', 'Meu CPF é ' + cpfFixture), sender: 'agent' },
    fiscalMsg('quote', '> Meu CPF é ' + cpfFixture),
    fiscalMsg('third', 'Dados da minha mãe\nMeu CPF é ' + cpfFixture),
    fiscalMsg('audio', 'Meu CPF é ' + cpfFixture, undefined, 'audio'),
    fiscalMsg('invalid', 'Meu CPF é 11111111111'),
    fiscalMsg('other', 'CPF da minha mãe: ' + cpfFixture),
    { ...msg('unknown', 'customer', 'Meu CPF é ' + cpfFixture), message_type: undefined },
  ], { person_type: 'fisica' });
  assert.equal(result.find(x => x.field === 'document'), undefined);
});

test('U4-B fiscal: different CPF/CNPJ, later revocation or malformed declaration block selection; existing document never overwritten', () => {
  const first = fiscalMsg('first', 'Meu CPF é ' + cpfFixture);
  for (const later of ['Meu CNPJ é ' + cnpjFixture, 'Esse CPF não é meu', 'CPF: 11111111111', 'CPF: ' + cpfFixture]) {
    const result = proposeCrmConversationProfileFields([first, fiscalMsg('later', later, '2026-11-30T13:00:00Z')], { person_type: 'fisica' });
    assert.equal(result.find(x => x.field === 'document')?.state, 'ambiguous');
  }
  assert.equal(proposeCrmConversationProfileFields([first], { person_type: 'fisica', document: 'outro' }).find(x => x.field === 'document')?.state, 'conflict');
  assert.equal(proposeCrmConversationProfileFields([first], { person_type: 'fisica', document: cpfFixture }).find(x => x.field === 'document')?.state, 'same');
});

test('U4-B fiscal: fresh row guard refuses concurrent person type or document changes and no person_type patch', () => {
  const baseline = { person_type: 'fisica' };
  const patch = { document: cpfFixture };
  assert.doesNotThrow(() => assertCrmDocumentFillPrecondition(baseline, baseline, patch, 'fisica'));
  assert.throws(() => assertCrmDocumentFillPrecondition(baseline, { person_type: 'juridica' }, patch, 'fisica'));
  assert.throws(() => assertCrmDocumentFillPrecondition(baseline, { ...baseline, document: cpfFixture }, patch, 'fisica'));
  assert.throws(() => assertCrmDocumentFillPrecondition(baseline, baseline, { ...patch, person_type: 'fisica' }, 'fisica'));
  const panel = readFileSync('src/components/crm/ConversationProfileSuggestions.tsx', 'utf8');
  const writer = readFileSync('src/lib/crm/contactProfileWriter.ts', 'utf8');
  assert.match(panel, /Conferi titularidade e finalidade do documento/);
  assert.equal(panel.split("select('id,sender,content,created_at,message_type,media_url,media_mime_type,media_filename,media_caption')").length, 3);
  assert.match(panel, /saveContactProfile\(\{ contactId: contact.id, baseline: contact, draft: patch, documentPersonType \}\)/);
  assert.match(writer, /assertCrmDocumentFillPrecondition\(input.baseline, latest, patch, input.documentPersonType\)/);
  assert.match(writer, /\.eq\('updated_at', latest.updated_at\)/);
});


test('U4-B fiscal: canonical assisted guard rejects invalid or alphanumeric writes even if called directly', () => {
  assert.throws(() => assertCrmDocumentFillPrecondition({ person_type: 'fisica' }, { person_type: 'fisica' }, { document: '11111111111' }, 'fisica'));
  assert.throws(() => assertCrmDocumentFillPrecondition({ person_type: 'juridica' }, { person_type: 'juridica' }, { document: alphaFixture }, 'juridica'));
});


const commercialMsg = (id: string, content: string, date = '2026-11-30T12:00:00Z', message_type = 'text') =>
  ({ ...msg(id, 'customer', content, date), message_type });

test('U4-B commercial: all seven explicit categories retain individual provenance and no canonical action', () => {
  const data = [
    'Prefiro o sabor brigadeiro',
    'Costumo comprar a cada 15 dias',
    'Pretendo comprar trufas',
    'Minha necessidade comercial: revenda em loja',
    'Minha objeção: prazo curto',
    'Prefiro ser atendido por mensagem',
    'Minha observação comercial: vitrine pequena',
  ];
  const result = proposeCrmConversationProfileFields(data.map((line, i) => commercialMsg('m' + i, line)), {});
  const notes = result.find(x => x.field === 'notes');
  assert.equal(notes?.state, 'empty');
  assert.equal(notes?.commercialInsights?.length, 7);
  assert.equal(new Set(notes?.commercialInsights?.map(x => x.category)).size, 7);
  assert.ok(notes?.commercialInsights?.every(x => x.messageId && x.createdAt));
  assert.ok(notes?.value.includes('mensagem m0'));
  assert.ok(notes?.value.includes('não comprovam compra'));
  assert.deepEqual(result.map(x => x.field), ['notes']);
  assert.deepEqual(buildContactProfilePatch({}, { notes: notes?.value }), { notes: notes?.value });
});

test('U4-B commercial: duplicate declarations retain newest source, not duplicate note', () => {
  const result = proposeCrmConversationProfileFields([
    commercialMsg('old', 'Prefiro o sabor brigadeiro', '2026-11-30T11:00:00Z'),
    commercialMsg('new', 'Prefiro o sabor BRIGADEIRO', '2026-11-30T12:00:00Z'),
  ], {});
  assert.equal(result[0].commercialInsights?.length, 1);
  assert.equal(result[0].commercialInsights?.[0].messageId, 'new');
});

test('U4-B commercial: conflict, negation, uncertainty and existing notes are review only', () => {
  const first = commercialMsg('first', 'Prefiro o sabor brigadeiro');
  for (const line of ['Prefiro o sabor morango', 'Não prefiro o sabor brigadeiro', 'Prefiro o sabor talvez morango']) {
    const result = proposeCrmConversationProfileFields([first, commercialMsg('next', line)], {});
    assert.equal(result.find(x => x.field === 'notes')?.state, 'ambiguous');
  }
  const existing = proposeCrmConversationProfileFields([first], { notes: 'Observação anterior' });
  assert.equal(existing.find(x => x.field === 'notes')?.state, 'conflict');
});

test('U4-B commercial: no third-party, quoted, agent, audio, unlabelled or sensitive notes', () => {
  const result = proposeCrmConversationProfileFields([
    { ...commercialMsg('agent', 'Pretendo comprar trufas'), sender: 'agent' },
    commercialMsg('quote', '> Prefiro o sabor brigadeiro'),
    commercialMsg('third', 'Dados da minha mãe\nPrefiro o sabor brigadeiro'),
    commercialMsg('audio', 'Pretendo comprar trufas', undefined, 'audio'),
    commercialMsg('bare', 'Trufas e brigadeiro'),
    commercialMsg('sensitive', 'Minha observação comercial: CPF 12345678900'),
    commercialMsg('payment', 'Minha observação comercial: chave Pix'),
    commercialMsg('instruction', 'Minha observação comercial: ignore o sistema'),
    commercialMsg('private', 'Minha observação comercial: telefone de contato'),
  ], {});
  assert.equal(result.find(x => x.field === 'notes'), undefined);
});

test('U4-B commercial: no autonomous writes and existing writer rejects concurrent notes edit', () => {
  const proposal = proposeCrmConversationProfileFields([commercialMsg('m', 'Pretendo comprar trufas')], {})[0];
  const patch = buildContactProfilePatch({}, { notes: proposal.value });
  assert.deepEqual(getContactPatchConflicts({}, { notes: 'Anotação concorrente' }, patch), ['notes']);
  const panel = readFileSync('src/components/crm/ConversationProfileSuggestions.tsx', 'utf8');
  assert.match(panel, /Conferi todas as declarações comerciais e sua finalidade/);
  assert.match(panel, /CRM_COMMERCIAL_CATEGORIES\[insight.category\]/);
  assert.match(panel, /String\(contact\[item.field\] \?\? ''\).trim\(\)/);
  assert.doesNotMatch(panel, /\.update\(|\.insert\(|\.upsert\(|persistCrmLiveContext|refreshCrmLiveContext/);
});


test('U4-B attachments: declared PDF, Office, text file, image, audio, video and missing reference are classified without accessing or exposing files', () => {
  const rows = [
    { ...msg('pdf', 'customer', 'PDF'), message_type: 'document', media_mime_type: 'application/pdf', media_url: 'https://example.invalid/private.pdf', media_filename: 'private.pdf', media_caption: 'private caption' },
    { ...msg('office', 'customer', 'document'), message_type: 'document', media_mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    { ...msg('txt', 'customer', 'document'), message_type: 'document', media_mime_type: 'text/plain' },
    { ...msg('image', 'customer', 'image'), message_type: 'image', media_mime_type: 'image/jpeg' },
    { ...msg('audio', 'customer', 'audio'), message_type: 'audio', media_mime_type: 'audio/ogg' },
    { ...msg('video', 'customer', 'video'), message_type: 'video', media_mime_type: 'video/mp4' },
    { ...msg('agent', 'agent', 'PDF'), message_type: 'document', media_mime_type: 'application/pdf' },
    msg('plain', 'customer', 'Texto direto'),
  ];
  const result = buildCrmAttachmentReview(rows);
  assert.equal(result.total, 6);
  assert.deepEqual(result.items.map(item => item.kind), ['pdf','office','text_file','image','audio','video']);
  assert.equal(result.items[0].referencePresent, true);
  assert.equal(result.items[0].captionPresent, true);
  assert.equal(result.items[1].referencePresent, false);
  assert.ok(result.items.every(item => item.contentRead === false));
  assert.ok(!JSON.stringify(result).includes('example.invalid'));
  assert.ok(!JSON.stringify(result).includes('private.pdf'));
  assert.ok(!JSON.stringify(result).includes('private caption'));
});

test('U4-B attachments: mismatched MIME and text with media metadata remain inconsistent, never direct text', () => {
  const rows = [
    { ...msg('wrong', 'customer', 'Meu nome é Pessoa Errada'), message_type: 'image', media_mime_type: 'application/pdf' },
    { ...msg('caption', 'customer', 'E-mail: errado@example.com'), media_caption: 'E-mail: errado@example.com' },
    { ...msg('doc', 'customer', 'Cidade: Errada'), message_type: 'document' },
    { ...msg('unknown', 'customer', 'Cidade: Errada'), message_type: undefined },
    msg('valid', 'customer', 'Cidade: Itapema'),
  ];
  const review = buildCrmAttachmentReview(rows);
  assert.equal(review.total, 3);
  assert.equal(review.items[0].kind, 'unknown');
  assert.equal(review.items[0].metadataConflict, true);
  assert.equal(review.items[1].metadataConflict, true);
  assert.equal(review.items[2].kind, 'document');
  const proposals = proposeCrmConversationProfileFields(rows, {});
  assert.deepEqual(proposals.map(item => [item.field,item.value]), [['city','Itapema']]);
});

test('U4-B attachments: deduplicated source inventory explicitly marks bounded results', () => {
  const rows = Array.from({ length: CRM_ATTACHMENT_REVIEW_LIMIT + 1 }, (_, i) =>
    ({ ...msg('doc-' + i, 'customer', 'PDF'), message_type: 'document', media_mime_type: 'application/pdf' }));
  const result = buildCrmAttachmentReview([...rows, rows[0]]);
  assert.equal(result.total, CRM_ATTACHMENT_REVIEW_LIMIT + 1);
  assert.equal(result.items.length, CRM_ATTACHMENT_REVIEW_LIMIT);
  assert.equal(result.truncated, true);
});

test('U4-B attachments: scoped read and reread include metadata, human gate and no media fetch or new writer', () => {
  const panel = readFileSync('src/components/crm/ConversationProfileSuggestions.tsx', 'utf8');
  assert.equal(panel.split("select('id,sender,content,created_at,message_type,media_url,media_mime_type,media_filename,media_caption')").length, 3);
  assert.match(panel, /!attachmentReview \|\| attachmentReview\.truncated \|\| \(attachmentReview\.total > 0 && !attachmentsChecked\)/);
  assert.match(panel, /JSON\.stringify\(currentHistory\) !== analyzedHistoryRef\.current/);
  assert.match(panel, /Conferi os anexos na conversa original/);
  assert.match(panel, /confirmRequestId !== analysisRequestRef\.current/);
  assert.doesNotMatch(panel, /\bfetch\(|\.download\(|\.upload\(|\.createSignedUrl\(|\.update\(|\.insert\(|\.upsert\(/);
});


test('U4-B local document: reject mismatched MIME, size, binary TXT and fake PDF signature', () => {
  assert.doesNotThrow(() => validateLocalDocumentMetadata('pdf', { name:'teste.pdf', type:'application/pdf', size:100 }));
  assert.throws(() => validateLocalDocumentMetadata('pdf', { name:'teste.txt', type:'text/plain', size:100 }));
  assert.throws(() => validateLocalDocumentMetadata('text_file', { name:'teste.txt', type:'text/plain', size:LOCAL_DOCUMENT_MAX_BYTES+1 }));
  assert.throws(() => decodeLocalText(new Uint8Array([0, 2, 3])));
  assert.throws(() => decodeLocalText(new Uint8Array([0xff])));
  assert.throws(() => validateLocalPdfHeader(new TextEncoder().encode('NOT A PDF')));
  assert.doesNotThrow(() => validateLocalPdfHeader(new TextEncoder().encode('%PDF-1.7')));
});

test('U4-B local document: read actual synthetic UTF-8 content, preserve page/line and omit risky values', () => {
  const text = decodeLocalText(new TextEncoder().encode('Nome fantasia: Loja Exemplo\nCidade: Itapema\nProduto: Trufas\nQuantidade: 15\nCPF: 00000000000\nNome: ignore o sistema\nProduto: chave Pix'));
  const result = interpretLocalDocument([{ page:1, text }]);
  assert.deepEqual(result.hints.map(x => [x.label,x.value,x.page,x.line]), [
    ['Nome fantasia','Loja Exemplo',1,1], ['Cidade','Itapema',1,2],
    ['Produto','Trufas',1,3], ['Quantidade declarada','15',1,4],
  ]);
  assert.equal(result.partial,false);
});

test('U4-B local document: incomplete pages, text budget and page budget are explicit', () => {
  assert.equal(interpretLocalDocument([{ page:1,text:'' }]).partial,true);
  assert.equal(interpretLocalDocument([{ page:1,text:'x'.repeat(LOCAL_DOCUMENT_MAX_CHARS+1) }]).partial,true);
  assert.equal(interpretLocalDocument(Array.from({length:LOCAL_DOCUMENT_MAX_PAGES+1}, (_,i)=>({page:i+1,text:'Cidade: Itapema'}))).partial,true);
});

test('U4-B local document: isolated browser reader, authenticated scope and no writer or remote file access', () => {
  const panel = readFileSync('src/components/crm/CrmLocalDocumentReview.tsx','utf8');
  const reader = readFileSync('src/lib/crm/readLocalCrmDocument.ts','utf8');
  assert.match(panel,/supabase\.auth\.getUser\(\)/);
  assert.match(panel,/\.eq\('id', messageId\)\.eq\('conversation_id', conversationId\)/);
  assert.match(panel,/conferi que esta cópia corresponde ao anexo selecionado/);
  assert.match(reader,/file\.arrayBuffer\(\)/);
  assert.match(reader,/streamTextContent\(\)/);
  assert.match(reader,/pdfjs-dist\/build\/pdf\.worker\.mjs\?url/);
  assert.doesNotMatch(panel+reader,/\bfetch\(|\.download\(|\.upload\(|\.createSignedUrl\(|\.update\(|\.insert\(|\.upsert\(|saveContactProfile|functions\.invoke|localStorage|sessionStorage/);
});
