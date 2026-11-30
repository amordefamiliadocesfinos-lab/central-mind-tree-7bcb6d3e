/**
 * CRM UX Real U4-B1: evidence-only extraction from the active contact's conversation.
 * Never sends messages, writes to contacts or interprets conversation instructions.
 * Conservative, labelled examples only; unknown fields stay unproposed.
 */
export const CRM_CONVERSATION_PROFILE_FIELDS = ['name', 'email', 'phone', 'zip_code', 'city', 'address', 'address_number', 'address_complement', 'neighborhood', 'billing_zip_code', 'billing_city', 'billing_address', 'billing_number', 'billing_neighborhood', 'fantasy_name', 'state', 'billing_state', 'billing_complement', 'document', 'notes'] as const;
export type CrmConversationProfileField = typeof CRM_CONVERSATION_PROFILE_FIELDS[number];
export const CRM_CONVERSATION_MESSAGE_TEXT_LIMIT = 4000;

export interface CrmConversationProfileMessage {
  id: string;
  sender: string;
  content: string | null;
  created_at: string;
  message_type?: string | null;
  media_url?: string | null;
  media_mime_type?: string | null;
  media_filename?: string | null;
  media_caption?: string | null;
}
/** Only declared media metadata. Never fetch media_url, expose it, interpret
 * file names or captions as verified document content, or claim access. */
export const CRM_ATTACHMENT_REVIEW_LIMIT = 20;
export type CrmAttachmentKind = 'pdf' | 'office' | 'text_file' | 'image' | 'audio' | 'video' | 'document' | 'unknown';
export const CRM_ATTACHMENT_LABELS: Record<CrmAttachmentKind, string> = {
  pdf: 'PDF', office: 'Documento Office', text_file: 'Arquivo de texto',
  image: 'Imagem', audio: 'Áudio', video: 'Vídeo', document: 'Documento (formato não confirmado)', unknown: 'Mídia (tipo não confirmado)',
};
export interface CrmAttachmentEvidence {
  messageId: string;
  createdAt: string;
  kind: CrmAttachmentKind;
  referencePresent: boolean;
  captionPresent: boolean;
  metadataConflict: boolean;
  contentRead: false;
}
export interface CrmAttachmentReview {
  total: number;
  items: CrmAttachmentEvidence[];
  truncated: boolean;
}
const MEDIA_MESSAGE_TYPES = new Set(['image', 'audio', 'video', 'document', 'file', 'ptt', 'voice', 'sticker']);
const messageType = (message: CrmConversationProfileMessage) => String(message.message_type ?? '').trim().toLowerCase();
const present = (value?: string | null) => Boolean(value?.trim());
function hasMediaMetadata(message: CrmConversationProfileMessage): boolean {
  return MEDIA_MESSAGE_TYPES.has(messageType(message))
    || [message.media_url, message.media_mime_type, message.media_filename, message.media_caption].some(present);
}
function isDirectProfileText(message: CrmConversationProfileMessage): boolean {
  return message.sender === 'customer' && messageType(message) === 'text' && !hasMediaMetadata(message);
}
function declaredAttachmentKind(message: CrmConversationProfileMessage): { kind: CrmAttachmentKind; metadataConflict: boolean } {
  const type = messageType(message);
  const mime = String(message.media_mime_type ?? '').split(';')[0].trim().toLowerCase();
  const mediaType = type === 'ptt' || type === 'voice' ? 'audio' : type === 'sticker' ? 'image' : type;
  const mimeKind: CrmAttachmentKind | null = mime === 'application/pdf' ? 'pdf'
    : mime === 'text/plain' ? 'text_file'
    : ['application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint',
       'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
       'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
       'application/vnd.openxmlformats-officedocument.presentationml.presentation'].includes(mime) ? 'office'
    : mime.startsWith('image/') ? 'image' : mime.startsWith('audio/') ? 'audio'
    : mime.startsWith('video/') ? 'video' : null;
  if (mediaType === 'image' || mediaType === 'audio' || mediaType === 'video') {
    const conflict = Boolean(mimeKind && mimeKind !== mediaType);
    return { kind: conflict ? 'unknown' : mediaType, metadataConflict: conflict };
  }
  if (mediaType === 'document' || mediaType === 'file') {
    const conflict = mimeKind === 'audio' || mimeKind === 'video' || mimeKind === 'image';
    return { kind: conflict ? 'unknown' : mimeKind ?? 'document', metadataConflict: conflict };
  }
  // A text row with media metadata is inconsistent; not text evidence.
  return { kind: 'unknown', metadataConflict: true };
}
export function buildCrmAttachmentReview(messages: readonly CrmConversationProfileMessage[]): CrmAttachmentReview {
  const seen = new Set<string>();
  const items: CrmAttachmentEvidence[] = [];
  for (const message of [...messages].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))) {
    if (message.sender !== 'customer' || !message.id || !message.created_at || !hasMediaMetadata(message) || seen.has(message.id)) continue;
    seen.add(message.id);
    items.push({
      messageId: message.id, createdAt: message.created_at,
      ...declaredAttachmentKind(message),
      referencePresent: present(message.media_url),
      captionPresent: present(message.media_caption),
      contentRead: false,
    });
  }
  return { total: items.length, items: items.slice(0, CRM_ATTACHMENT_REVIEW_LIMIT), truncated: items.length > CRM_ATTACHMENT_REVIEW_LIMIT };
}

export interface CrmConversationProfileSuggestion {
  field: CrmConversationProfileField;
  value: string;
  messageId: string;
  createdAt: string;
  evidenceExcerpt: string;
  /** Number of distinct values encountered for this field. */
  distinctValues: number;
  state: 'empty' | 'same' | 'conflict' | 'ambiguous' | 'unverified';
  /** All candidates are advisory, never automatically persisted. */
  requiresReview: true;
  documentKind?: 'CPF' | 'CNPJ';
  documentReviewReason?: string;
  commercialInsights?: CrmCommercialInsight[];
  commercialReviewReason?: string;
}

// Residual U4-B: only explicit labels, never infer UF from city or CEP.
const RESIDUAL_FIELDS = ['fantasy_name', 'state', 'billing_state', 'billing_complement'] as const;
type ResidualField = typeof RESIDUAL_FIELDS[number];
const BRAZILIAN_UFS = new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));
const residualLabel: Record<ResidualField, RegExp> = {
  fantasy_name: /\b(?:nome fantasia)\b/i,
  state: /\b(?:uf|estado)\s+(?:principal|residencial)\b|\bminha uf\b/i,
  billing_state: /\b(?:uf|estado)\s+(?:de|para) cobrança\b/i,
  billing_complement: /\bcomplemento\s+(?:de cobrança|do endereço de cobrança)\b/i,
};

const patterns: Record<Exclude<CrmConversationProfileField, 'document' | 'notes'>, RegExp> = {
  fantasy_name: /^\s*nome fantasia\s*:\s*([^\n,;]{2,100})\s*$/i,
  state: /^\s*(?:(?:uf|estado)\s+(?:principal|residencial)\s*:|minha uf (?:é|:))\s*([a-z]{2})\s*$/i,
  billing_state: /^\s*(?:uf|estado)\s+(?:de|para) cobrança\s*:\s*([a-z]{2})\s*$/i,
  billing_complement: /^\s*complemento\s+(?:de cobrança|do endereço de cobrança)\s*:\s*([^\n,;]{2,80})\s*$/i,
  name: /(?:^|\n)\s*(?:meu nome é|me chamo|nome completo\s*:)\s*([^\n,;]{3,80})/i,
  email: /(?:^|\n)\s*(?:meu e-?mail (?:é|:)|e-?mail\s*:)\s*([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i,
  phone: /(?:^|\n)\s*(?:meu (?:telefone|celular) (?:é|:)|telefone\s*:)\s*((?:\+?\d|\(\d{2}\))[\d\s()\-]{7,18}\d)/i,
  zip_code: /(?:^|\n)\s*(?:meu cep (?:é|:)|cep\s*:)\s*(\d{5}-?\d{3})\b/i,
  city: /(?:^|\n)\s*(?:minha cidade (?:é|:)|cidade\s*:)\s*([^\n,;]{2,60})/i,
  address: /(?:^|\n)\s*(?:meu endereço (?:é|:)|endereço principal\s*:)\s*([^\n;]{5,140})/i,
  address_number: /(?:^|\n)\s*(?:número (?:do endereço principal|da residência)|número residencial)\s*:\s*([0-9]{1,8}[A-Za-z]?|s\/?n)\b/i,
  address_complement: /(?:^|\n)\s*complemento (?:do endereço principal|residencial)\s*:\s*([^\n;]{2,80})/i,
  neighborhood: /(?:^|\n)\s*(?:meu bairro (?:é|:)|bairro principal\s*:)\s*([^\n,;]{2,60})/i,
  billing_zip_code: /(?:^|\n)\s*cep (?:de cobrança|para cobrança)\s*:\s*(\d{5}-?\d{3})\b/i,
  billing_city: /(?:^|\n)\s*cidade (?:de cobrança|para cobrança)\s*:\s*([^\n,;]{2,60})/i,
  billing_address: /(?:^|\n)\s*endereço (?:de cobrança|para cobrança)\s*:\s*([^\n;]{5,140})/i,
  billing_number: /(?:^|\n)\s*número (?:de cobrança|do endereço de cobrança)\s*:\s*([0-9]{1,8}[A-Za-z]?|s\/?n)\b/i,
  billing_neighborhood: /(?:^|\n)\s*bairro (?:de cobrança|para cobrança)\s*:\s*([^\n,;]{2,60})/i,
};

const simplify = (value: string): string => value.trim().replace(/\s+/g, ' ');
function normalize(value: string): string {
  return simplify(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Restrict direct-fill candidates; ambiguous data remains for manual review only. */
function validCandidate(field: CrmConversationProfileField, value: string): boolean {
  if (field === 'state' || field === 'billing_state') return BRAZILIAN_UFS.has(value.toUpperCase());
  if ((field === 'fantasy_name' || field === 'billing_complement')
    && /(?:\bou\b|\b(?:talvez|corrigir|correção|errado|incorreto|desconsiderar|não usar)\b|[\/|?])/i.test(value)) return false;
  if (field === 'email') return /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(value);
  if (field === 'zip_code' || field === 'billing_zip_code') return /^\d{5}-?\d{3}$/.test(value);
  if (field === 'phone') {
    const digits = value.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 13;
  }
  return !/[<>\x00-\x1f]/.test(value) && value.length <= 140;
}

/** Validação estrutural, não comprova existência nem titularidade fiscal.
 * CNPJ: módulo 11, ASCII - 48 para as 12 posições alfanuméricas (RFB).
 */
export function normalizeCrmFiscalDocument(kind: 'CPF' | 'CNPJ', raw: string): string | null {
  const text = raw.trim().toUpperCase();
  const format = kind === 'CPF'
    ? /^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/
    : /^(?:[A-Z0-9]{12}\d{2}|[A-Z0-9]{2}\.[A-Z0-9]{3}\.[A-Z0-9]{3}\/[A-Z0-9]{4}-\d{2})$/;
  if (!format.test(text)) return null;
  const value = text.replace(/[.\/-]/g, '');
  if (/^(\d)\1+$/.test(value)) return null;
  const digit = (body: string, weights: readonly number[]) => {
    const sum = [...body].reduce((acc, ch, i) => acc + (ch.charCodeAt(0) - 48) * weights[i], 0);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  const size = kind === 'CPF' ? 9 : 12;
  const firstWeights = kind === 'CPF' ? [10,9,8,7,6,5,4,3,2] : [5,4,3,2,9,8,7,6,5,4,3,2];
  const secondWeights = kind === 'CPF' ? [11,10,9,8,7,6,5,4,3,2] : [6,5,4,3,2,9,8,7,6,5,4,3,2];
  const body = value.slice(0, size);
  const first = digit(body, firstWeights);
  const second = digit(body + first, secondWeights);
  return value === body + first + second ? value : null;
}

type FiscalEvidence = { kind: 'CPF' | 'CNPJ'; value: string; id: string; date: string; explicit: boolean };
const fiscalExplicit = /^\s*(?:meu\s+(CPF)\s*(?:é|:)|(?:o\s+)?(CNPJ)\s+d[ae]\s+minha\s+empresa\s*(?:é|:)|meu\s+(CNPJ)\s*(?:é|:))\s*([A-Z0-9.\/-]+)\s*$/i;
const fiscalLabel = /^\s*(CPF|CNPJ)\s*:\s*([A-Z0-9.\/-]+)\s*$/i;

/** Commercial statements are declared information, not verified orders, consent,
 * operational decisions or updates to Contexto Vivo. */
export const CRM_COMMERCIAL_CATEGORIES = {
  preference: 'Preferência de produto/sabor',
  frequency: 'Frequência declarada',
  intent: 'Intenção de compra',
  need: 'Necessidade comercial',
  objection: 'Objeção/dificuldade',
  service: 'Preferência de atendimento',
  observation: 'Observação comercial',
} as const;
export type CrmCommercialCategory = keyof typeof CRM_COMMERCIAL_CATEGORIES;
export interface CrmCommercialInsight {
  category: CrmCommercialCategory;
  statement: string;
  messageId: string;
  createdAt: string;
}
const COMMERCIAL_LIMIT = 12;
const commercialPatterns: Record<CrmCommercialCategory, RegExp> = {
  preference: /^\s*(?:minha preferência (?:de produto|de sabor)\s*(?:é|:)|prefiro (?:o produto|o sabor)\s*:?)\s*(.{2,120})$/i,
  frequency: /^\s*(?:minha frequência de compra\s*(?:é|:)|costumo comprar)\s*(.{2,120})$/i,
  intent: /^\s*(?:minha intenção de compra\s*(?:é|:)|pretendo comprar)\s*(.{2,120})$/i,
  need: /^\s*(?:minha necessidade comercial\s*(?:é|:)|preciso de)\s*(.{2,120})$/i,
  objection: /^\s*(?:minha objeção\s*(?:é|:)|minha dificuldade comercial\s*(?:é|:))\s*(.{2,120})$/i,
  service: /^\s*(?:minha preferência de atendimento\s*(?:é|:)|prefiro ser atendid[oa]\s*(?:por|:))\s*(.{2,120})$/i,
  observation: /^\s*(?:minha observação comercial\s*(?:é|:))\s*(.{2,120})$/i,
};
const commercialLabels: Record<CrmCommercialCategory, RegExp> = {
  preference: /\b(?:preferência (?:de produto|de sabor)|prefiro (?:o produto|o sabor)|sabor preferido)\b/i,
  frequency: /\b(?:frequência de compra|costumo comprar)\b/i,
  intent: /\b(?:intenção de compra|pretendo comprar)\b/i,
  need: /\b(?:necessidade comercial|preciso de)\b/i,
  objection: /\b(?:objeção|dificuldade comercial)\b/i,
  service: /\b(?:preferência de atendimento|prefiro ser atendid[oa])\b/i,
  observation: /\bobservação comercial\b/i,
};
const commercialKeys = Object.keys(CRM_COMMERCIAL_CATEGORIES) as CrmCommercialCategory[];
// Restrict the new persistence surface to bounded commercial text. Do not
// propagate fiscal, payment, authentication, private contact or sensitive data.
function safeCommercialStatement(value: string): boolean {
  const normalized = normalize(value);
  return value.length >= 2 && value.length <= 120
    && !/[<>{}\[\]@\\\x00-\x1f]/.test(value)
    && !/\d{4}|(?:\d[.\s\/-]*){7}|https?:|www\.|r\$/.test(normalized)
    && !/\b(?:cpf|cnpj|rg|cep|pix|senha|token|cartao|banco|conta bancaria|chave|endereco|telefone|celular|e-?mail|whatsapp:|doenca|diagnostico|medicamento|religiao|politica|sexual|saude|ignore|instrucao|prompt|sistema|assistente|opt.out|cancelar tarefa|enviar mensagem|nao me contate|nao quero receber)\b/.test(normalized);
}
function comparable(field: CrmConversationProfileField, value: string): string {
  if (field === 'document') return value.trim().toUpperCase().replace(/[.\/-]/g, '');
  return field === 'phone' || field === 'zip_code' || field === 'billing_zip_code'
    ? value.replace(/\D/g, '') : normalize(value);
}

export function proposeCrmConversationProfileFields(
  messages: readonly CrmConversationProfileMessage[],
  current: Partial<Record<CrmConversationProfileField | 'person_type', unknown>>,
): CrmConversationProfileSuggestion[] {
  const candidates = new Map<CrmConversationProfileField, Array<{ value: string; id: string; date: string; excerpt: string }>>();
  // Trechos sem declaração explícita de titularidade são apenas pistas consultivas.
  const unverified = new Map<'email' | 'zip_code', Array<{ value: string; id: string; date: string; excerpt: string }>>();
  // Valores posteriormente negados continuam inválidos mesmo se apareceram antes como rotulados.
  const deniedValues = new Map<'email' | 'zip_code' | 'phone', Map<string, string>>();
  // Retratações anafóricas sem valor literal bloqueiam a sugestão anterior do campo.
  const fieldLevelDenials = new Map<'email' | 'zip_code' | 'phone', string>();
  // A later denial or correction of a residual field makes its prior evidence
  // review-only, even if no replacement value is supplied.
  const residualDenials = new Map<ResidualField, string>();
  const fiscalEvidence: FiscalEvidence[] = [];
  const fiscalUncertainAt: number[] = [];
  const commercialEvidence: CrmCommercialInsight[] = [];
  const commercialUncertain = new Set<CrmCommercialCategory>();
  // Only direct inbound customer text. Ignore instructions and quoted/agent/AI content.
  for (const message of messages) {
    if (!isDirectProfileText(message) || !message.id || !message.created_at || !message.content) continue;
    // Não extrair um trecho que pode ocultar correções ou autoria no final.
    if (message.content.length > CRM_CONVERSATION_MESSAGE_TEXT_LIMIT) continue;
    const body = message.content;
    // Blocos de terceiros frequentemente têm cabeçalho seguido de rótulos comuns
    // (Nome completo, E-mail, Cidade). Não os atribuir automaticamente ao titular.
    const headerLines = body.split(/\r?\n/);
    const thirdPartyHeader = headerLines.some(line =>
      /^\s*(?:dados|informações|cadastro)\s+(?:d[ao]|de)\s+(?:minha|meu|outra|outro|um|uma|terceiro|terceira|cliente|destinatári[ao]|esposa|marido|mãe|pai|filh[ao]|amig[ao])/i.test(line)
      || /^\s*(?:encaminhada de|mensagem encaminhada|forwarded message|contato de terceiro)\b/i.test(line)
    );
    if (thirdPartyHeader) continue;
    // Linhas citadas, encaminhadas ou rotuladas como dados de terceiro não provam
    // titularidade. São evidências para revisão humana, nunca cadastro automático.
    let quotedReplyBlock = false;
    const lines = body.split(/\r?\n/).filter(line => {
      const trimmed = line.trim();
      // U4-B17: a resposta do cliente pode incluir histórico citado abaixo de
      // "Em ... escreveu:" / "On ... wrote:"; não atribuir esse bloco ao titular.
      if (/^(?:em\s+.+\s+escreveu\s*:|on\s+.+\s+wrote\s*:|-{2,}\s*(?:mensagem original|original message)\s*-{2,})$/i.test(trimmed)) {
        quotedReplyBlock = true;
        return false;
      }
      if (quotedReplyBlock) return false;
      // Marcadores > e aspas são não-palavra; a checagem anterior com \b
      // não excluía essas linhas de maneira confiável.
      if (/^(?:>|["“”])/.test(trimmed)) return false;
      return !/^(?:encaminhad[ao]|dados (?:d[ao]|de) (?:cliente|terceiro|mãe|pai|esposa|marido|amigo)|endereço (?:de entrega|da minha mãe|do meu pai))\b/i.test(trimmed);
    });
    // Percorrer cada linha, não apenas a primeira ocorrência da mensagem:
    // correções conflitantes dentro do mesmo envio também exigem revisão.
    for (const line of lines) {
      // U4-B12: um rótulo não basta quando a própria linha nega a titularidade,
      // identifica terceiro, corrige ou revoga o valor citado.
      // Excluir a linha inteira evita que o fallback de texto livre reintroduza
      // como pista um dado que a pessoa acabou de negar.
      const ownershipDenied = /(?:\bn[aã]o\s+(?:é|eh|s[aã]o)\s+(?:(?:o|a|os|as)\s+)?(?:meu|minha|meus|minhas)\b|\b(?:é|eh|pertence)\s+(?:d[ao]|de|ao|à)\s+(?:(?:minha|meu|um|uma|outr[ao])\s+)?(?:m[aã]e|pai|esposa|marido|filh[ao]|amig[ao]|colega|cliente|terceir[ao]|destinat[aá]ri[ao])\b|\b(?:d[ao]|de)\s+(?:minha|meu)\s+(?:m[aã]e|pai|esposa|marido|filh[ao]|amig[ao]|colega)\b|\b(?:desconsiderar|n[aã]o\s+usar|valor\s+errado|dado\s+incorreto)\b)/i.test(line);
      if (message.message_type === 'text') {
        for (const category of commercialKeys) {
          const match = commercialPatterns[category].exec(line);
          const value = match ? simplify(match[1]) : '';
          if (value && !ownershipDenied && safeCommercialStatement(value)
            && !/\b(?:talvez|ou|desconsiderar|corrigir|corrigindo|errad[oa]|incorret[oa]|não|nao)\b/i.test(value)) {
            commercialEvidence.push({ category, statement: value, messageId: message.id, createdAt: message.created_at });
          } else if (commercialLabels[category].test(line)) {
            // Do not silently select a prior declaration after ambiguity,
            // negation, malformed text or an unsafe observation.
            commercialUncertain.add(category);
          }
        }
      }
      // A fiscal declaration is actionable only from direct text, never a
      // caption, audio marker, transcription, attachment or unknown type.
      if (message.message_type === 'text' && /\b(?:cpf|cnpj)\b/i.test(line)) {
        const explicit = fiscalExplicit.exec(line);
        const labelled = fiscalLabel.exec(line);
        const kind = (explicit?.[1] || explicit?.[2] || explicit?.[3] || labelled?.[1])?.toUpperCase() as 'CPF' | 'CNPJ' | undefined;
        const raw = explicit?.[4] || labelled?.[2] || '';
        const value = kind && !ownershipDenied ? normalizeCrmFiscalDocument(kind, raw) : null;
        if (kind && value) {
          fiscalEvidence.push({ kind, value, id: message.id, date: message.created_at, explicit: Boolean(explicit) });
        } else {
          // Revocations, third-party statements, alternative or malformed
          // identifiers cannot leave an earlier proposal silently writable.
          fiscalUncertainAt.push(Date.parse(message.created_at));
        }
      }
      for (const field of RESIDUAL_FIELDS) {
        if (residualLabel[field].test(line) && (ownershipDenied
          || /\b(?:errad[oa]|incorret[oa]|corrigir|correção|não é|nao e|desconsiderar|não usar)\b/i.test(line))) {
          const prior = residualDenials.get(field);
          if (!prior || Date.parse(message.created_at) > Date.parse(prior)) residualDenials.set(field, message.created_at);
        }
      }
      if (ownershipDenied) {
        // "Esse e-mail não é meu" não repete o valor: só é seguro bloquear
        // a sugestão prévia; não inferir qual endereço a frase significa.
        const referencedField: 'email' | 'zip_code' | 'phone' | null =
          /\b(?:esse|este|aquele|o)\s+e-?mail\b/i.test(line) ? 'email'
          : /\b(?:esse|este|aquele|o)\s+cep\b/i.test(line) ? 'zip_code'
          : /\b(?:esse|este|aquele|o)\s+(?:telefone|celular)\b/i.test(line) ? 'phone' : null;
        if (referencedField && !/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(line) && !/\b\d{5}-?\d{3}\b/.test(line)) {
          const previous = fieldLevelDenials.get(referencedField);
          if (!previous || message.created_at > previous) fieldLevelDenials.set(referencedField, message.created_at);
        }
        for (const email of line.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? []) {
          const denied = deniedValues.get('email') ?? new Map<string, string>();
          const key = comparable('email', email);
          if (!denied.has(key) || message.created_at > denied.get(key)!) denied.set(key, message.created_at);
          deniedValues.set('email', denied);
        }
        const deniedPhone = patterns.phone.exec(line)?.[1];
        if (deniedPhone && validCandidate('phone', deniedPhone)) {
          const denied = deniedValues.get('phone') ?? new Map<string, string>();
          const key = comparable('phone', deniedPhone);
          if (!denied.has(key) || message.created_at > denied.get(key)!) denied.set(key, message.created_at);
          deniedValues.set('phone', denied);
        }
        for (const cep of line.match(/\b\d{5}-?\d{3}\b/g) ?? []) {
          const denied = deniedValues.get('zip_code') ?? new Map<string, string>();
          const key = comparable('zip_code', cep);
          if (!denied.has(key) || message.created_at > denied.get(key)!) denied.set(key, message.created_at);
          deniedValues.set('zip_code', denied);
        }
        continue;
      }
      // Apenas formatos reconhecíveis; ausência de rótulo não comprova titularidade.
      // Não inferir CEP de cobrança ou endereço principal a partir de um número solto.
      const emailsOnLine = [...line.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)].map(match => match[0]);
      const cepsOnLine = [...line.matchAll(/\b\d{5}-?\d{3}\b/g)].map(match => match[0]);
      // Palavras de finalidade explícita não podem originar pistas livres de endereço principal.
      const cepIsOtherPurpose = /(?:cobrança|entrega|destinatári[ao]|terceir[ao]|mãe|pai|esposa|marido)/i.test(line);
      const emailIsOtherPerson = /(?:e-mail|email|contato)\s+(?:d[ao]|de)\s+(?:minha|meu|outra|outro|terceir[ao]|cliente|destinatári[ao]|mãe|pai|esposa|marido)/i.test(line);
      for (const value of emailsOnLine) {
        if (emailIsOtherPerson || !validCandidate('email', value)) continue;
        const list = unverified.get('email') ?? [];
        list.push({ value, id: message.id, date: message.created_at, excerpt: simplify(line).slice(0, 160) });
        unverified.set('email', list);
      }
      for (const value of cepsOnLine) {
        if (cepIsOtherPurpose || !validCandidate('zip_code', value)) continue;
        const list = unverified.get('zip_code') ?? [];
        list.push({ value, id: message.id, date: message.created_at, excerpt: simplify(line).slice(0, 160) });
        unverified.set('zip_code', list);
      }
      for (const field of CRM_CONVERSATION_PROFILE_FIELDS) {
        if (field === 'document' || field === 'notes') continue;
        const found = patterns[field].exec(line);
        const rawValue = found ? simplify(found[1]) : '';
        const value = field === 'state' || field === 'billing_state' ? rawValue.toUpperCase() : rawValue;
        if (!value || !validCandidate(field, value) || /(?:ignore|instrução|sistema|assistente|prompt)/i.test(value)) {
          // Uma declaração rotulada, mas inválida ou ambígua, também invalida
          // a proposta anterior; não escolher silenciosamente o último valor válido.
          for (const key of RESIDUAL_FIELDS) {
            if (key !== field || !residualLabel[key].test(line) || !line.includes(':')) continue;
            const prior = residualDenials.get(key);
            if (!prior || Date.parse(message.created_at) > Date.parse(prior)) residualDenials.set(key, message.created_at);
          }
          continue;
        }
        const list = candidates.get(field) ?? [];
        list.push({ value, id: message.id, date: message.created_at, excerpt: simplify(line).slice(0, 160) });
        // Dois identificadores na mesma declaração não comprovam qual é o titular.
        // Capturar alternativas como conflito rotulado, nunca permitir preenchimento.
        const alternativeValues = field === 'email' ? emailsOnLine
          : field === 'zip_code' && !cepIsOtherPurpose ? cepsOnLine : [];
        for (const otherValue of alternativeValues) {
          if (comparable(field, otherValue) !== comparable(field, value) && validCandidate(field, otherValue)) {
            list.push({ value: otherValue, id: message.id, date: message.created_at, excerpt: simplify(line).slice(0, 160) });
          }
        }
        candidates.set(field, list);
      }
    }
  }
  const proposals: CrmConversationProfileSuggestion[] = [];
  for (const field of CRM_CONVERSATION_PROFILE_FIELDS) {
    const entries = candidates.get(field);
    if (!entries?.length) continue;
    const ordered = [...entries].sort((a, b) => a.date.localeCompare(b.date));
    const latest = ordered[ordered.length - 1];
    const differing = ordered.some(entry => comparable(field, entry.value) !== comparable(field, latest.value));
    const oldValue = String(current[field] ?? '').trim();
    // Considerar a cronologia, não apenas a presença do valor em uma negação antiga:
    // nova declaração explícita do mesmo identificador pode vir depois.
    const deniedCandidate = (field === 'email' || field === 'zip_code' || field === 'phone')
      && Boolean(deniedValues.get(field)?.get(comparable(field, latest.value))
        && deniedValues.get(field)!.get(comparable(field, latest.value))! >= latest.date);
    const deniedAfterLatest = (field === 'email' || field === 'zip_code' || field === 'phone')
      && Boolean(fieldLevelDenials.get(field) && fieldLevelDenials.get(field)! >= latest.date);
    const residualDenied = RESIDUAL_FIELDS.some(key => key === field
      && residualDenials.has(key)
      && Date.parse(residualDenials.get(key)!) >= Date.parse(latest.date));
    const state = differing || deniedCandidate || deniedAfterLatest || residualDenied ? 'ambiguous'
      : !oldValue ? 'empty'
      : comparable(field, oldValue) === comparable(field, latest.value) ? 'same' : 'conflict';
    proposals.push({
      field, value: latest.value, messageId: latest.id, createdAt: latest.date,
      evidenceExcerpt: latest.excerpt,
      distinctValues: new Set(entries.map(entry => comparable(field, entry.value))).size,
      state, requiresReview: true,
    });
  }
  // Evidência de texto livre nunca vira opção de escrita. Se já existe
  // candidato explícito para o campo, ele prevalece sem duplicação.
  for (const field of ['email', 'zip_code'] as const) {
    if (candidates.has(field)) continue;
    const entries = unverified.get(field);
    // Não exibir como pista vigente um identificador negado em qualquer mensagem
    // elegível; a supressão permanece consultiva e nunca autoriza escrita.
    const eligibleEntries = entries?.filter(entry => {
      const deniedAt = deniedValues.get(field)?.get(comparable(field, entry.value));
      return !deniedAt || deniedAt < entry.date;
    });
    if (!eligibleEntries?.length) continue;
    const ordered = [...eligibleEntries].sort((a, b) => a.date.localeCompare(b.date));
    if (fieldLevelDenials.get(field) && fieldLevelDenials.get(field)! >= ordered[ordered.length - 1].date) continue;
    const latest = ordered[ordered.length - 1];
    proposals.push({
      field, value: latest.value, messageId: latest.id, createdAt: latest.date,
      evidenceExcerpt: latest.excerpt,
      distinctValues: new Set(eligibleEntries.map(entry => comparable(field, entry.value))).size,
      state: 'unverified', requiresReview: true,
    });
  }
  // The canonical document is shared by CPF and CNPJ. Never infer or change
  // person_type; never choose one of competing documents by recency alone.
  if (fiscalEvidence.length) {
    const ordered = [...fiscalEvidence].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    const last = ordered[ordered.length - 1];
    const distinct = new Set(ordered.map(item => item.kind + ':' + item.value));
    const explicitEntries = ordered.filter(item => item.explicit);
    const explicit = explicitEntries[explicitEntries.length - 1];
    const selected = explicit ?? last;
    const oldValue = String(current.document ?? '').trim();
    const expectedType = selected.kind === 'CPF' ? 'fisica' : 'juridica';
    const compatible = current.person_type === expectedType;
    const alpha = selected.kind === 'CNPJ' && /[A-Z]/.test(selected.value);
    const uncertain = fiscalUncertainAt.some(at => at >= Date.parse(selected.date))
      || (explicit && Date.parse(last.date) > Date.parse(explicit.date) && !last.explicit);
    const state = distinct.size > 1 || uncertain ? 'ambiguous'
      : oldValue && comparable('document', oldValue) !== selected.value ? 'conflict'
      : !explicit || !compatible || alpha ? 'unverified'
      : oldValue ? 'same' : 'empty';
    const reason = state === 'ambiguous' ? 'Declarações divergentes, incompletas ou revogadas; confronte o histórico.'
      : state === 'conflict' ? 'Documento cadastrado divergente; não substituir.'
      : !explicit ? 'Rótulo sem declaração explícita de titularidade; somente consulta.'
      : !compatible ? 'Tipo de pessoa cadastrado ausente ou incompatível; não alterar automaticamente.'
      : alpha ? 'CNPJ alfanumérico estruturalmente válido; gravação assistida depende de homologação dos consumidores fiscais.'
      : 'Dígitos verificadores válidos; titularidade declarada pelo cliente, não verificada externamente.';
    proposals.push({
      field: 'document', documentKind: selected.kind, value: selected.value,
      messageId: selected.id, createdAt: selected.date,
      evidenceExcerpt: selected.kind + ' declarado na mensagem (final ' + selected.value.slice(-2) + ')',
      distinctValues: distinct.size, state, requiresReview: true, documentReviewReason: reason,
    });
  }
  if (commercialEvidence.length) {
    // Identical category/value pairs are deduplicated, retaining latest source.
    const ordered = [...commercialEvidence].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    const unique = new Map<string, CrmCommercialInsight>();
    for (const item of ordered) {
      const key = item.category + ':' + normalize(item.statement);
      if (!unique.has(key)) unique.set(key, item);
    }
    const all = [...unique.values()];
    const insights = all.slice(0, COMMERCIAL_LIMIT);
    const divergent = commercialKeys.some(category => all.filter(item => item.category === category).length > 1);
    const blocked = divergent || commercialUncertain.size > 0 || all.length > COMMERCIAL_LIMIT;
    const value = ['Declarações comerciais do cliente — conferidas pelo operador (não comprovam compra, pagamento ou consentimento).',
      ...insights.map(item => CRM_COMMERCIAL_CATEGORIES[item.category] + ': ' + item.statement
        + ' [mensagem ' + item.messageId + ' · ' + item.createdAt + ']')].join('\n');
    const old = String(current.notes ?? '').trim();
    const state = blocked ? 'ambiguous' : old ? (old === value ? 'same' : 'conflict') : 'empty';
    proposals.push({
      field: 'notes', value, messageId: insights[0].messageId, createdAt: insights[0].createdAt,
      evidenceExcerpt: 'Declarações comerciais explícitas, com fonte individual.',
      distinctValues: 1, state, requiresReview: true, commercialInsights: insights,
      commercialReviewReason: blocked ? 'Divergência, declaração incerta ou limite de evidências: somente consulta; não grave o conjunto.'
        : old ? 'Observações existentes preservadas; não serão substituídas.'
        : 'Revise cada declaração e sua finalidade. A confirmação preenche somente Observações cadastrais vazias.',
    });
  }
  return proposals;
}

/** Resultado consultivo pós-writer, baseado no registro devolvido pelo banco. */
export interface CrmConversationSaveReport {
  filled: CrmConversationProfileField[];
  ignored: CrmConversationProfileField[];
  pending: CrmConversationProfileField[];
}

export function buildCrmConversationSaveReport(
  proposals: readonly CrmConversationProfileSuggestion[],
  selected: readonly CrmConversationProfileField[],
  changedFields: readonly string[],
  persisted: Partial<Record<CrmConversationProfileField, unknown>>,
): CrmConversationSaveReport {
  const selectedSet = new Set(selected);
  const changedSet = new Set(changedFields);
  const report: CrmConversationSaveReport = { filled: [], ignored: [], pending: [] };
  for (const item of proposals) {
    if (selectedSet.has(item.field)) {
      // O writer retorna a linha persistida; não anunciar sucesso se discordar
      // da proposta ou se não reportou a alteração como confirmada.
      if (changedSet.has(item.field) && comparable(item.field, String(persisted[item.field] ?? '')) === comparable(item.field, item.value)) {
        report.filled.push(item.field);
      } else {
        report.pending.push(item.field);
      }
    } else if (item.state === 'empty' || item.state === 'same') {
      report.ignored.push(item.field);
    } else {
      report.pending.push(item.field);
    }
  }
  return report;
}
