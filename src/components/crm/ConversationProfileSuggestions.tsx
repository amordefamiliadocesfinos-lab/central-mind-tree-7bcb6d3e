import { useEffect, useRef, useState } from 'react';
import type { Contact } from '@/hooks/useContacts';
import { supabase } from '@/integrations/supabase/client';
import { saveContactProfile } from '@/lib/crm/contactProfileWriter';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { CrmLocalDocumentReview } from './CrmLocalDocumentReview';
import type { CrmDocumentEvidenceChange } from '@/lib/crm/privateDocumentAssistantEvidence';
import { CrmPrivateDocumentPilot } from './CrmPrivateDocumentPilot';
import { CRM_PRIVATE_DOCUMENT_PILOT_ENABLED } from '@/lib/crm/privateDocumentPilot';
import {
  proposeCrmConversationProfileFields,
  CRM_COMMERCIAL_CATEGORIES,
  buildCrmAttachmentReview,
  CRM_ATTACHMENT_LABELS,
  type CrmAttachmentReview,
  buildCrmConversationSaveReport,
  type CrmConversationSaveReport,
  type CrmConversationProfileMessage,
  CRM_CONVERSATION_MESSAGE_TEXT_LIMIT,
  type CrmConversationProfileField,
  type CrmConversationProfileSuggestion,
} from '@/lib/crm/conversationProfileSuggestions';

const labels = {
  name: 'Nome', email: 'E-mail', phone: 'Telefone',
  zip_code: 'CEP principal', city: 'Cidade principal', address: 'Endereço principal',
  address_number: 'Número principal', address_complement: 'Complemento principal',
  neighborhood: 'Bairro principal', billing_zip_code: 'CEP de cobrança',
  billing_city: 'Cidade de cobrança', billing_address: 'Endereço de cobrança',
  billing_number: 'Número de cobrança', billing_neighborhood: 'Bairro de cobrança',
  fantasy_name: 'Nome fantasia', state: 'UF principal', billing_state: 'UF de cobrança',
  billing_complement: 'Complemento de cobrança', document: 'CPF / CNPJ', notes: 'Observações comerciais',
};
const CRM_CONVERSATION_PAGE_SIZE = 200;
const CRM_CONVERSATION_REVIEW_LIMIT = 1000;

const states = {
  empty: 'Campo vazio — conferir',
  same: 'Já cadastrado',
  conflict: 'Diferente do cadastro — não substituir',
  ambiguous: 'Informações divergentes na conversa — revisar',
  unverified: 'Texto livre: titularidade não comprovada — somente conferência, não pode preencher',
};

export function ConversationProfileSuggestions({
  contact, conversationId, editing, onSaved, onReviewChange, onDocumentEvidenceChange,
}: { contact: Contact; conversationId?: string | null; editing: boolean;
  onSaved?: (contact: Contact) => void; onReviewChange?: (active: boolean) => void; onDocumentEvidenceChange?: CrmDocumentEvidenceChange;
}) {
  const [loading, setLoading] = useState(false);
  const [scannedCount, setScannedCount] = useState(0);
  const [scanLimitReached, setScanLimitReached] = useState(false);
  const [oversizedMessageCount, setOversizedMessageCount] = useState(0);
  const [analyzedLatestMessageId, setAnalyzedLatestMessageId] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<CrmConversationProfileSuggestion[] | null>(null);
  const [attachmentReview, setAttachmentReview] = useState<CrmAttachmentReview | null>(null);
  const [localAttachmentId, setLocalAttachmentId] = useState<string | null>(null);
  const [attachmentsChecked, setAttachmentsChecked] = useState(false);
  const [saveReport, setSaveReport] = useState<CrmConversationSaveReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedFields, setSelectedFields] = useState<CrmConversationProfileField[]>([]);
  const [saving, setSaving] = useState(false);
  const saveRef = useRef(false);
  const analysisRequestRef = useRef(0);
  // Apenas RAM da aba atual; nenhuma cópia adicional em storage ou no servidor.
  const analyzedHistoryRef = useRef<string | null>(null);
  useEffect(() => {
    onReviewChange?.(selectedFields.length > 0 || attachmentsChecked || saving);
  }, [selectedFields, attachmentsChecked, saving, onReviewChange]);

  // A resposta de uma consulta antiga não pode ser aplicada após troca de atendimento.
  useEffect(() => {
    setLoading(false);
    setSuggestions(null);
    setAttachmentReview(null);
    setLocalAttachmentId(null);
    setAttachmentsChecked(false);
    setSaveReport(null);
    setSelectedFields([]);
    setScannedCount(0);
    setScanLimitReached(false);
    setOversizedMessageCount(0);
    setAnalyzedLatestMessageId(null);
    analyzedHistoryRef.current = null;
    setError(null);
    return () => { analysisRequestRef.current += 1; };
  }, [contact.id, conversationId]);

  const analyze = async () => {
    if (!conversationId || editing || loading) return;
    setLoading(true);
    setSelectedFields([]);
    setSuggestions(null);
    setAttachmentReview(null);
    setLocalAttachmentId(null);
    setAttachmentsChecked(false);
    setSaveReport(null);
    setScannedCount(0);
    setScanLimitReached(false);
    setOversizedMessageCount(0);
    setAnalyzedLatestMessageId(null);
    analyzedHistoryRef.current = null;
    setError(null);
    const requestedContactId = contact.id;
    const requestedConversationId = conversationId;
    const requestId = ++analysisRequestRef.current;
    const isCurrentRequest = () => analysisRequestRef.current === requestId;
    try {
      // A conversa precisa pertencer ao contato aberto; RLS da sessão continua obrigatório.
      const { data: boundConversation, error: boundError } = await supabase.from('service_conversations')
        .select('id,contact_id')
        .eq('id', requestedConversationId)
        .eq('contact_id', requestedContactId)
        .maybeSingle();
      if (!isCurrentRequest()) return;
      if (boundError || !boundConversation) throw new Error('Conversa não vinculada ao contato selecionado.');
      // Paginação somente leitura, sempre na mesma conversa autorizada.
      // O teto explícito evita consultas ilimitadas e alegações de cobertura total.
      const collected: CrmConversationProfileMessage[] = [];
      for (let offset = 0; offset < CRM_CONVERSATION_REVIEW_LIMIT; offset += CRM_CONVERSATION_PAGE_SIZE) {
        const { data, error: queryError } = await supabase.from('service_messages')
          .select('id,sender,content,created_at,message_type,media_url,media_mime_type,media_filename,media_caption')
          .eq('conversation_id', requestedConversationId)
          .eq('sender', 'customer')
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(offset, offset + CRM_CONVERSATION_PAGE_SIZE - 1);
        if (!isCurrentRequest()) return;
        if (queryError) throw queryError;
        const page = (data ?? []) as CrmConversationProfileMessage[];
        collected.push(...page);
        if (page.length < CRM_CONVERSATION_PAGE_SIZE) break;
      }
      // Mudança de atendimento invalida a evidência (a instância também é keyed pelo contato).
      if (!isCurrentRequest()) return;
      analyzedHistoryRef.current = JSON.stringify(collected);
      setScannedCount(collected.length);
      setOversizedMessageCount(collected.filter(message => (message.content?.length ?? 0) > CRM_CONVERSATION_MESSAGE_TEXT_LIMIT).length);
      setAnalyzedLatestMessageId(collected[0]?.id ?? null);
      setScanLimitReached(collected.length >= CRM_CONVERSATION_REVIEW_LIMIT);
      setAttachmentReview(buildCrmAttachmentReview(collected));
      setSuggestions(proposeCrmConversationProfileFields(collected, contact));
    } catch {
      if (isCurrentRequest()) setError('Não foi possível confirmar a conversa vinculada ou consultar suas mensagens autorizadas.');
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  };

  const confirmSelected = async () => {
    if (saveRef.current || loading || scanLimitReached || oversizedMessageCount > 0 || !analyzedHistoryRef.current || !analyzedLatestMessageId || !conversationId || !suggestions || !selectedFields.length || editing) return;
    if (!attachmentReview || attachmentReview.truncated || (attachmentReview.total > 0 && !attachmentsChecked)) return;
    const confirmRequestId = analysisRequestRef.current;
    const accepted = suggestions.filter(item => selectedFields.includes(item.field) && item.state === 'empty');
    if (!accepted.length || accepted.length !== selectedFields.length) return;
    const fiscal = accepted.find(item => item.field === 'document');
    const documentPersonType = fiscal?.documentKind === 'CPF' ? 'fisica' : fiscal?.documentKind === 'CNPJ' ? 'juridica' : null;
    if (fiscal && (!documentPersonType || contact.person_type !== documentPersonType)) return;
    const patch: Partial<Contact> = {};
    for (const item of accepted) {
      if (String(contact[item.field] ?? '').trim()) return;
      (patch as Record<string, unknown>)[item.field] = item.value;
    }
    saveRef.current = true;
    setSaving(true);
    try {
      // Reconfirmar o vínculo antes de permitir a persistência cadastral.
      const { data: activeConversation, error: scopeError } = await supabase.from('service_conversations')
        .select('id,contact_id')
        .eq('id', conversationId)
        .eq('contact_id', contact.id)
        .maybeSingle();
      if (scopeError || !activeConversation) throw new Error('A conversa não está mais vinculada ao contato. Reabra a ficha e consulte novamente.');
      // Novas mensagens invalidam a proposta. Exigir leitura atual antes de gravar.
      const { data: latestMessage, error: latestError } = await supabase.from('service_messages')
        .select('id')
        .eq('conversation_id', conversationId)
        .eq('sender', 'customer')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (latestError || !latestMessage || latestMessage.id !== analyzedLatestMessageId) {
        throw new Error('Novas mensagens ou alterações no histórico exigem conferir novamente os dados da conversa.');
      }
      // Contraprova de toda a janela examinada: edição, exclusão ou mudança de ordem
      // em mensagem antiga também invalida a proposta, não só um novo último ID.
      const currentHistory: CrmConversationProfileMessage[] = [];
      for (let offset = 0; offset < CRM_CONVERSATION_REVIEW_LIMIT; offset += CRM_CONVERSATION_PAGE_SIZE) {
        const { data: pageData, error: historyError } = await supabase.from('service_messages')
          .select('id,sender,content,created_at,message_type,media_url,media_mime_type,media_filename,media_caption')
          .eq('conversation_id', conversationId)
          .eq('sender', 'customer')
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(offset, offset + CRM_CONVERSATION_PAGE_SIZE - 1);
        if (historyError) throw historyError;
        const page = (pageData ?? []) as CrmConversationProfileMessage[];
        currentHistory.push(...page);
        if (page.length < CRM_CONVERSATION_PAGE_SIZE) break;
      }
      if (currentHistory.length >= CRM_CONVERSATION_REVIEW_LIMIT || JSON.stringify(currentHistory) !== analyzedHistoryRef.current) {
        throw new Error('O histórico mudou desde a análise ou está incompleto. Confira novamente antes de preencher.');
      }
      if (confirmRequestId !== analysisRequestRef.current) throw new Error('Atendimento alterado; confira novamente.');
      // Escritor oficial: releitura, delta e comparação de versão antes de salvar.
      const saved = documentPersonType
        ? await saveContactProfile({ contactId: contact.id, baseline: contact, draft: patch, documentPersonType })
        : await saveContactProfile({ contactId: contact.id, baseline: contact, draft: patch });
      const report = buildCrmConversationSaveReport(suggestions, selectedFields, saved.changedFields, saved.contact);
      onSaved?.(saved.contact);
      setSaveReport(report);
      setSelectedFields([]);
      setSuggestions(null);
    setAttachmentReview(null);
    setLocalAttachmentId(null);
    setAttachmentsChecked(false);
      analyzedHistoryRef.current = null;
      if (report.filled.length) toast.success(`${report.filled.length} campo(s) confirmado(s) na ficha.`);
      if (report.pending.some(field => selectedFields.includes(field))) toast.warning('Nem todos os campos selecionados foram confirmados. Consulte o resumo antes de tentar novamente.');
    } catch (error) {
      toast.error(fiscal ? 'Documento não confirmado. Confira a titularidade, o tipo de pessoa e a ficha atual antes de tentar novamente.' : error instanceof Error ? error.message : 'Dados não confirmados; confira a ficha antes de tentar novamente.');
    } finally {
      saveRef.current = false;
      setSaving(false);
    }
  };

  return (
    <section className="space-y-2 rounded-lg border p-3" aria-label="Sugestões cadastrais da conversa">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold">Dados encontrados na conversa</h3>
          <p className="text-[11px] text-muted-foreground">Consulta de evidências. Nenhum dado é salvo automaticamente.</p>
        </div>
        <Button type="button" size="sm" variant="outline"
          disabled={!conversationId || editing || loading || saving}
          onClick={() => void analyze()}>
          {loading ? 'Conferindo...' : 'Conferir dados da conversa'}
        </Button>
      </div>
      {!conversationId && <p className="text-xs text-muted-foreground">Abra um atendimento com conversa vinculada para consultar.</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {saveReport && (
        <div role="status" aria-label="Resumo da confirmação cadastral" className="space-y-1 rounded-md border p-2 text-xs">
          <p className="font-semibold">Resultado da conferência cadastral</p>
          <p>Preenchidos ({saveReport.filled.length}): {saveReport.filled.map(field => labels[field]).join(', ') || 'Nenhum'}</p>
          <p>Ignorados ({saveReport.ignored.length}): {saveReport.ignored.map(field => labels[field]).join(', ') || 'Nenhum'}</p>
          <p>Pendentes ({saveReport.pending.length}): {saveReport.pending.map(field => labels[field]).join(', ') || 'Nenhum'}</p>
          <p className="text-muted-foreground">Resumo baseado no retorno do cadastro salvo. Campos pendentes exigem nova conferência; nenhum deles foi confirmado por este resumo.</p>
        </div>
      )}
      {suggestions?.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Nenhum campo explícito identificado nas mensagens examinadas. Isso não significa que o dado inexista.
        </p>
      )}
      {suggestions !== null && (
        <p className="text-[11px] text-muted-foreground">
          Mensagens do cliente consultadas: {scannedCount}. Apenas texto direto sem metadados de mídia é usado para sugerir preenchimento.
          {scanLimitReached ? ' Limite de 1.000 atingido; o histórico pode conter outras informações.' : ''}
        </p>
      )}
      {attachmentReview && attachmentReview.total > 0 && (
        <section aria-label="Conferência de anexos da conversa" className="space-y-1.5 rounded-md border p-2 text-xs">
          <h4 className="font-semibold">Anexos do cliente ({attachmentReview.total})</h4>
          <p className="text-muted-foreground">O inventário usa somente metadados registrados; tipo e referência não comprovam conteúdo, autenticidade ou acesso. A leitura de uma cópia local, quando disponível, é uma operação consultiva separada.</p>
          {attachmentReview.items.map(item => (
            <div key={item.messageId} className="rounded border p-1.5">
              <p className="font-medium">{CRM_ATTACHMENT_LABELS[item.kind]} — conteúdo não analisado</p>
              <p className="text-muted-foreground">{item.referencePresent ? 'Referência registrada; acesso não verificado' : 'Sem referência de arquivo registrada'}.{item.captionPresent ? ' Legenda presente, não interpretada.' : ''}{item.metadataConflict ? ' Metadados inconsistentes; conferir na conversa.' : ''}</p>
              <p className="text-[10px] text-muted-foreground">Fonte: mensagem {item.messageId} · {item.createdAt}</p>
              {CRM_PRIVATE_DOCUMENT_PILOT_ENABLED && (item.kind === 'pdf' || item.kind === 'image') && !item.referencePresent && !item.metadataConflict && !editing && !saving && conversationId && <CrmPrivateDocumentPilot key={`${contact.id}|${conversationId}|${item.messageId}`} contactId={contact.id} conversationId={conversationId} messageId={item.messageId} onDocumentEvidenceChange={onDocumentEvidenceChange} />}
              {CRM_PRIVATE_DOCUMENT_PILOT_ENABLED && (item.kind === 'pdf' || item.kind === 'image') && item.referencePresent && !item.metadataConflict && !editing && !saving && conversationId && <CrmPrivateDocumentPilot key={`historical|${contact.id}|${conversationId}|${item.messageId}`} contactId={contact.id} conversationId={conversationId} messageId={item.messageId} historical onDocumentEvidenceChange={onDocumentEvidenceChange} />}
              {(item.kind === 'pdf' || item.kind === 'text_file') && item.referencePresent && !item.metadataConflict && !attachmentReview.truncated && !scanLimitReached && !oversizedMessageCount && !editing && !saving && conversationId && (
                localAttachmentId === item.messageId
                  ? <CrmLocalDocumentReview key={`${contact.id}|${conversationId}|${item.messageId}`} contactId={contact.id} conversationId={conversationId} messageId={item.messageId} kind={item.kind} onClose={() => setLocalAttachmentId(null)} />
                  : <Button type="button" size="sm" variant="outline" onClick={() => setLocalAttachmentId(item.messageId)}>Analisar cópia local</Button>
              )}
            </div>
          ))}
          {attachmentReview.truncated ? <p role="alert" className="text-amber-700 dark:text-amber-300">Lista parcial de anexos; preenchimento bloqueado. Confira o histórico no atendimento.</p>
            : <label className="flex items-start gap-2">
                <input type="checkbox" checked={attachmentsChecked} disabled={editing || saving || scanLimitReached || oversizedMessageCount > 0}
                  onChange={event => setAttachmentsChecked(event.target.checked)} />
                <span>Conferi os anexos na conversa original e não há conflito com as declarações textuais selecionadas. Não estou confirmando leitura pelo Assistente.</span>
              </label>}
        </section>
      )}
      {suggestions?.map(item => (
        <div key={item.field} className="rounded-md border bg-muted/20 p-2 text-xs">
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5" aria-label={item.field === 'document' ? 'Conferi titularidade e finalidade do documento; selecionar para confirmação' : item.field === 'notes' ? 'Conferi todas as declarações comerciais e sua finalidade; selecionar observações' : `Selecionar ${labels[item.field]}`}
              checked={selectedFields.includes(item.field)}
              disabled={item.state !== 'empty' || scanLimitReached || oversizedMessageCount > 0 || editing || saving}
              onChange={event => setSelectedFields(current => event.target.checked
                ? [...current, item.field] : current.filter(field => field !== item.field))} />
            <span className="font-semibold">{item.documentKind ?? labels[item.field]}{item.field === 'notes' ? ` (${item.commercialInsights?.length ?? 0} declarações)` : `: ${item.value}`}</span>
          </label>
          <p className="text-muted-foreground">{item.field === 'document' && item.state === 'unverified' ? 'Somente conferência — preenchimento bloqueado' : states[item.state]}</p>
          {item.field === 'document' && <p className="text-[11px] text-muted-foreground">{item.documentReviewReason} {item.state === 'empty' && 'Marque apenas se conferiu a titularidade e a finalidade cadastral na conversa original.'}</p>}
          {item.field === 'notes' && (
            <div className="mt-2 space-y-1.5">
              <p className="text-[11px] text-muted-foreground">{item.commercialReviewReason}</p>
              {item.commercialInsights?.map(insight => (
                <div key={insight.category + ':' + insight.messageId + ':' + insight.statement} className="rounded border p-1.5">
                  <p className="font-medium">{CRM_COMMERCIAL_CATEGORIES[insight.category]}: {insight.statement}</p>
                  <p className="text-[10px] text-muted-foreground">Fonte: mensagem {insight.messageId} · {insight.createdAt}</p>
                </div>
              ))}
              <p className="text-[10px] text-muted-foreground">Declarações, não fatos operacionais: não alteram pedidos, pagamentos, consentimento, tarefas ou Contexto Vivo.</p>
            </div>
          )}
          {item.distinctValues > 1 && (
            <p role="status" className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
              {item.distinctValues} valores diferentes encontrados na conversa. A informação exige confronto das fontes; não escolha apenas a mais recente.
            </p>
          )}
          <p className="mt-1 break-words text-[11px] text-muted-foreground">
            Trecho da conversa: “{item.evidenceExcerpt}”
          </p>
          <p className="text-[10px] text-muted-foreground">
            Fonte: mensagem {item.messageId} · {item.createdAt}
          </p>
        </div>
      ))}
      {oversizedMessageCount > 0 && suggestions !== null && (
        <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
          {oversizedMessageCount} mensagem(ns) ultrapassam {CRM_CONVERSATION_MESSAGE_TEXT_LIMIT} caracteres; análise integral indisponível e preenchimento bloqueado.
        </p>
      )}
      {scanLimitReached && suggestions !== null && (
        <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
          Histórico parcialmente examinado: preenchimento automático bloqueado para evitar conflito com mensagens não consultadas.
        </p>
      )}
      {suggestions && suggestions.length > 0 && (
        <div className="space-y-1.5">
          <Button type="button" size="sm" disabled={saving || scanLimitReached || oversizedMessageCount > 0 || !selectedFields.length || editing || !attachmentReview || attachmentReview.truncated || (attachmentReview.total > 0 && !attachmentsChecked)}
            onClick={() => void confirmSelected()}>
            {saving ? 'Confirmando campos...' : `Confirmar e preencher ${selectedFields.length} campo(s) vazio(s)`}
          </Button>
          {selectedFields.length > 0 && <Button type="button" size="sm" variant="ghost" disabled={saving}
            onClick={() => setSelectedFields([])}>Cancelar seleção</Button>}
          <p className="text-[11px] text-muted-foreground">
          Revise autoria, finalidade e conflitos. CPF/CNPJ exige conferência específica de titularidade; dígitos válidos não comprovam identidade. Opt-out, Próxima Ação e campos financeiros não são preenchidos.
          </p>
        </div>
      )}
    </section>
  );
}
