import { getCrmProviderEventPresentation } from '@/lib/crm/socialEventReview';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { FileText, Loader2, Send, MessageCircle, AArrowDown, AArrowUp, Paperclip, X, Mic, Video, BrainCircuit, ExternalLink, BookOpen } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { toast } from 'sonner';
import { normalizeCrmStage } from '@/lib/crm/model';
import { completeCrmReactivationIfDue } from '@/lib/crm/reactivation';
import { suggestCrmResultFromContext, classifyCrmAnalysisFailure, type CrmAnalysisFailure } from '@/lib/crm/aiResultSuggestion';
import { buildCrmAiContext, defaultCrmAiContextSources, isCrmAiPerformanceLoggingEnabled, normalizeCrmAiMessageContent } from '@/lib/crm/aiContext';
import { recommendCrmNextAction, type CrmNextActionRecommendation } from '@/lib/crm/aiNextActionRecommendation';
import { suggestCrmReplyFromContext } from '@/lib/crm/aiReplySuggestion';
import { isCrmSimpleConfirmationCandidate } from '@/lib/crm/consultativeTriage';
import { summarizeCrmAssistantReply } from '@/lib/crm/assistantReplyProvenance';
import { isRecentIdenticalCrmOutbound } from '@/lib/crm/recentReplySimilarity';
import { recentCommercialReferences } from '@/lib/crm/recentCommercialReference';
import { CRM_PRIVATE_DOCUMENT_PILOT_ENABLED, canReviewPrivateConversationAttachment } from '@/lib/crm/privateDocumentPilot';
import { historicalAttachmentReference } from '@/lib/crm/historicalDocumentReview';
import { CrmPrivateDocumentPilot } from './CrmPrivateDocumentPilot';
import { CrmCommercialPortfolio } from './CrmCommercialPortfolio';
import { CrmAudioReview } from './CrmAudioReview';
import { audioAttachmentReference, sameAudioScope, prioritizeLatestAudioReview, type CrmAudioEvidence } from '@/lib/crm/audioReview';
import { mediaModality, updateMediaEvidence, visibleMediaEvidence, retainAvailableMediaEvidence, type CrmMediaEvidenceSlots } from '@/lib/crm/multimodalEvidence';
import { buildReviewedMediaGuidance } from '@/lib/crm/reviewedMediaGuidance';
import type { CrmDocumentEvidenceChange, CrmDocumentAssistantEvidence } from '@/lib/crm/privateDocumentAssistantEvidence';
import { CrmAssistantCard, type CrmAssistantAnalysis } from './CrmAssistantCard';
import { canPrepareCrmNextActionReview, advanceCrmSuggestionEpoch, createCrmSuggestionHandoff, decideCrmSuggestion, emptyCrmSuggestionReview, getCrmDraftPreparationDecision, type CrmSuggestionEpoch } from '@/lib/crm/suggestionReview';
import { getFollowUpCycleLabel, getFollowUpLimitNotice, type FollowUpCycleState } from '@/lib/crm/followUpCycle';
import { loadFollowUpCycle, registerFollowUpAttemptIfReal } from '@/lib/crm/followUpTracking';
import { refreshCrmLiveContext } from '@/lib/crm/liveContext';
import { buildCrmCommunicationDecision, DEFAULT_BUILDING_COMMUNICATION_PROFILE } from '@/lib/crm/communication';
import { calculateRepurchaseSignal, hasFutureCrmReactivation, loadRepurchaseOrders } from '@/lib/crm/repurchase';
import { loadPostSaleEligibility } from '@/lib/crm/postSale';
import { evaluatePostSaleApproach, getPostSaleDeliveryReview, getPostSaleScheduledReview, withExistingPostSaleObligation, preparePostSaleCheckIn, recognizeLinkedPostSaleFeedback } from '@/lib/crm/postSaleApproach';
import { resolveCrmLifecycleOpportunity } from '@/lib/crm/lifecycleOpportunity';
import { clearPostSaleOrderContext, setPostSaleOrderContext } from '@/lib/crm/postSaleOrderContext';
import { CRM_EXTERNAL_WHATSAPP_NOTICE, getWhatsAppContactUrl, isMetaCustomerServiceWindowOpen, getMetaWindowPresentation, hasMetaWindowEvidenceMismatch } from '@/lib/crm/whatsappOperational';
import { isInstagramCustomerServiceWindowOpen } from '../../../supabase/functions/_shared/instagram/message-window';


interface Message {
  id: string;
  conversation_id: string;
  sender: 'customer' | 'agent' | 'ai_suggestion';
  content: string;
  is_ai_suggested: boolean;
  created_at: string;
  source: 'mobile' | 'crm' | 'provider' | 'legacy' | null;
  delivery_status: string | null;
  message_type: string;
  media_url: string | null;
  media_mime_type: string | null;
  media_filename: string | null;
  media_caption: string | null;
}

interface ContactChatPanelProps {
  contactId: string;
  contactName?: string | null;
  contactHandle?: string | null;
  contactAvatar?: string | null;
  funnelStage?: string | null;
  /** ID de conversa já conhecido pelo consumidor (ex: Inbox). Evita a consulta de descoberta. */
  knownConversationId?: string | null;
  /** F03: projection evidence for the same selected conversation, informative only. */
  knownLastInboundAt?: string | null;
  onWindowRefreshRequested?: () => void | Promise<void>;
  /** Opt-out comercial já conhecido pelo consumidor (ex: Inbox). Evita uma consulta isolada em contacts. */
  knownCommercialOptOut?: boolean;
  /** Classe de altura do painel. Padrão: h-[60vh] min-h-[400px] */
  heightClassName?: string;
  /** A apresentação da IA pode ficar no painel contextual sem mover seus estados. */
  assistantPortalTarget?: HTMLElement | null;
  documentEvidence?: CrmDocumentAssistantEvidence | null;
  documentContactType?: string | null;
  onDismissDocumentEvidence?: () => void;
  onDocumentEvidenceChange?: CrmDocumentEvidenceChange;
  onAssistantRequested?: () => void;
  onMessageSent?: (content: string) => void | Promise<void>;
  /** C1-B: atualizar a fila após QUALQUER envio confirmado, sem criar Resultado. */
  onOutboundConfirmed?: () => void | Promise<void>;
  /** D-01: indica texto/anexo não enviado ou envio em andamento para proteger transições da Inbox. */
  onDraftStateChange?: (hasPendingDraft: boolean) => void;
  onSendingStateChange?: (sending: boolean) => void;
  /** F4.2: pré-seleciona o Resultado sugerido no fluxo canônico de "Registrar resultado". */
  onUseSuggestedResult?: (resultCode: string, review: {isCurrent:()=>boolean;onAccepted:()=>void}) => void;
  suggestionProjectionStamp?: string;
  /** S4 candidato: claim local de uma preparação consultiva por conversa/mensagem. */
  claimAutomaticPreparation?: (conversationId: string, inboundId: string) => boolean;
  automaticPreparationReason?: string;
  onSuggestionEpochChanged?: (epoch: CrmSuggestionEpoch|null)=>void;
  /** F5.2.3: abre o agendamento manual oficial após o limite do ciclo. */
  onScheduleManualFollowUp?: () => void;
  /** F5.2.3: abre o registro canônico de Resultado sem pré-seleção. */
  onRegisterManualResult?: () => void;
  /** F2-B: somente foca o campo de resposta do contato atual, nunca envia. */
  focusRequest?: { id: number; contactId: string; conversationId?: string | null; prepareAssistant?: boolean } | null;
  /** Descarta a solicitação após consumi-la para não reanalisar ao remontar abas. */
  onPreparationHandled?: (requestId: number) => void;
}

const CHAT_FONT_KEY = 'crm-chat-font-size';
const MIN_FONT = 12;
const MAX_FONT = 22;

/** Move somente a apresentação; não cria outra instância do motor de IA. */
function CrmAssistantPortal({ target, children }: { target?: HTMLElement | null; children: ReactNode }) {
  return target ? createPortal(children, target) : <>{children}</>;
}

export function ContactChatPanel({ contactId, contactName, contactHandle, contactAvatar, funnelStage, knownConversationId, knownLastInboundAt, onWindowRefreshRequested, knownCommercialOptOut, heightClassName, assistantPortalTarget, documentEvidence, documentContactType, onDismissDocumentEvidence, onDocumentEvidenceChange, onAssistantRequested, onMessageSent, onOutboundConfirmed, onDraftStateChange, onSendingStateChange, onUseSuggestedResult, suggestionProjectionStamp, claimAutomaticPreparation, automaticPreparationReason, onSuggestionEpochChanged, onScheduleManualFollowUp, onRegisterManualResult, focusRequest, onPreparationHandled }: ContactChatPanelProps) {
  const [conversationId, setConversationId] = useState<string | null>(null);
  // F5.2.1 — estado da conversa usado para identificar follow-up real (informativo).
  const [conversationMeta, setConversationMeta] = useState<{
    channel: string;
    attendance_state: string | null;
    return_at: string | null;
    last_inbound_at: string | null;
    last_outbound_at: string | null;
  } | null>(null);
  const [followUpCycle, setFollowUpCycle] = useState<FollowUpCycleState | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [mediaEvidence,setMediaEvidence]=useState<CrmMediaEvidenceSlots>([]);
  const visibleMedia=visibleMediaEvidence(mediaEvidence,{contactId,conversationId,knownConversationId});
  const audioEvidence=visibleMedia.find(e=>mediaModality(e)==='audio')??null;
  const videoEvidence=visibleMedia.find(e=>mediaModality(e)==='video')??null;
  const videoPlayers=useRef(new Map<string,HTMLVideoElement>());
  const audioScopeRef=useRef({contactId,conversationId,knownConversationId});
  audioScopeRef.current={contactId,conversationId,knownConversationId};
  const onAudioEvidence=(scope:{contactId:string;conversationId:string;messageId:string},evidence:CrmAudioEvidence|null)=>{
    const current=audioScopeRef.current;
    if(current.contactId!==scope.contactId||current.conversationId!==scope.conversationId||(current.knownConversationId&&current.knownConversationId!==scope.conversationId))return;
    if(evidence&&!sameAudioScope(evidence,scope))return;
    setMediaEvidence(previous=>updateMediaEvidence(previous,current,scope,evidence));
    if(evidence)onAssistantRequested?.();
  };
  useEffect(()=>{setMediaEvidence([])},[contactId,knownConversationId,conversationId]);
  useEffect(()=>{
    let actor:string|null|undefined;
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
      const currentActor=session?.user.id??null;
      if(event==='SIGNED_OUT'||(actor!==undefined&&actor!==currentActor))setMediaEvidence([]);
      actor=currentActor;
    });
    return()=>subscription.unsubscribe();
  },[]);
  useEffect(()=>{
    setMediaEvidence(previous=>retainAvailableMediaEvidence(previous,import.meta.env.VITE_SUPABASE_URL,messages));
  },[messages]);
  const [commercialOptOut, setCommercialOptOut] = useState(() => knownCommercialOptOut ?? false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const sendInFlight = useRef(false);
  const [analyzing, setAnalyzing] = useState(false);
  // F4.5 — uma única análise por vez; invalidada sempre que o contexto muda.
  const [analysis, setAnalysis] = useState<CrmAssistantAnalysis | null>(null);
  const [analysisError, setAnalysisError] = useState<false|CrmAnalysisFailure>(false);
  const [analyzedAt, setAnalyzedAt] = useState<CrmSuggestionEpoch|null>(null);
  const [review,setReview] = useState(emptyCrmSuggestionReview);
  const [analysisInvalidated,setAnalysisInvalidated] = useState(false);
  const [clockNow, setClockNow] = useState(() => Date.now());
  // Quando o operador usa uma resposta sugerida, guardamos o contexto que a
  // originou. Se entrar/sair mensagem depois, o texto não continua parecendo atual.
  const [aiDraftStamp, setAiDraftStamp] = useState<CrmSuggestionEpoch|null>(null);

  const [text, setText] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const [portfolioScope,setPortfolioScope]=useState<string|null>(null);
  useEffect(() => {
    onDraftStateChange?.(Boolean(text.trim() || attachment || sending));
  }, [text, attachment, sending, onDraftStateChange]);
  useEffect(() => () => onDraftStateChange?.(false), [onDraftStateChange]);
  const [fontSize, setFontSize] = useState<number>(() => {
    const stored = Number(localStorage.getItem(CHAT_FONT_KEY));
    return stored >= MIN_FONT && stored <= MAX_FONT ? stored : 14;
  });
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const isCustomerReply = messages[messages.length - 1]?.sender === 'customer';
  const outboundBlocked = commercialOptOut && !isCustomerReply;
  const isInstagramConversation = conversationMeta?.channel === 'instagram';
  const whatsappUrl = isInstagramConversation ? null : getWhatsAppContactUrl(contactHandle);
  const metaWindowClosed = Boolean(conversationMeta) && !(isInstagramConversation
    ? isInstagramCustomerServiceWindowOpen(conversationMeta?.last_inbound_at, clockNow)
    : isMetaCustomerServiceWindowOpen(conversationMeta?.last_inbound_at, clockNow));
  const windowPresentation = getMetaWindowPresentation(conversationMeta?.last_inbound_at, clockNow);
  const latestReviewableAudio=normalizeCrmAiMessageContent(messages[messages.length-1]).contentAvailability==='audio_untranscribed'?prioritizeLatestAudioReview(import.meta.env.VITE_SUPABASE_URL,conversationId,knownConversationId,conversationMeta?.channel,loading,messages):null;
  const reviewedGuidance=useMemo(()=>buildReviewedMediaGuidance({contactId,conversationId,knownConversationId,messages,document:documentEvidence,audio:audioEvidence,video:videoEvidence,loading,canPrepareReply:!commercialOptOut&&!outboundBlocked&&!metaWindowClosed&&conversationMeta?.channel==='whatsapp'&&isCustomerReply}),[contactId,conversationId,knownConversationId,messages,documentEvidence,audioEvidence,videoEvidence,loading,commercialOptOut,outboundBlocked,metaWindowClosed,conversationMeta?.channel,isCustomerReply]);
  const windowEvidenceMismatch = Boolean(!isInstagramConversation && knownConversationId && conversationId === knownConversationId && conversationMeta && hasMetaWindowEvidenceMismatch(knownLastInboundAt, conversationMeta.last_inbound_at));

  useEffect(() => {
    const interval = window.setInterval(() => setClockNow(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  // S1.2: observed local context, not a server transaction or durable revision.
  const messageStamp = useMemo(()=>JSON.stringify(messages.map(m=>[m.id,m.conversation_id,m.sender,m.content,m.created_at,m.delivery_status,m.message_type,m.media_caption])),[messages]);
  const contextStamp=JSON.stringify([contactId,knownConversationId,conversationId,loading,messageStamp,funnelStage,conversationMeta,knownCommercialOptOut,commercialOptOut,suggestionProjectionStamp,documentEvidence,audioEvidence,videoEvidence,reviewedGuidance.draft]);
  const epochRef=useRef<CrmSuggestionEpoch|null>(null);
  const contextEpoch=advanceCrmSuggestionEpoch(epochRef.current,contextStamp);
  epochRef.current=contextEpoch;
  const mountedRef=useRef(false);
  const analyzedRequestKeyRef=useRef<string|null>(null);
  const analysisRunRef=useRef<object|null>(null);
  const analysisVersionRef=useRef(0);
  const visibleVersion=analysisVersionRef.current;
  const aiDraftStale=Boolean(aiDraftStamp&&aiDraftStamp!==contextEpoch);
  const draftRef=useRef({text,attachment:Boolean(attachment),sending});
  draftRef.current={text,attachment:Boolean(attachment),sending};
  const isEpochCurrent=(epoch:CrmSuggestionEpoch)=>mountedRef.current&&epochRef.current===epoch;
  const reviewIsCurrent=()=>Boolean(analyzedAt&&isEpochCurrent(analyzedAt)&&analysisVersionRef.current===visibleVersion);
  useLayoutEffect(()=>{mountedRef.current=true;return()=>{mountedRef.current=false;analysisRunRef.current=null;analysisVersionRef.current++}},[]);
  const prepareSuggestedDraft=(suggested:string,epoch:CrmSuggestionEpoch):boolean=>{
    if(!isEpochCurrent(epoch))return false;
    const decision=getCrmDraftPreparationDecision(draftRef.current,suggested);
    if(decision==='blocked'){toast.warning('Remova conscientemente o anexo ou aguarde o envio antes de usar a sugestão.');return false}
    if(decision==='confirm_replace'&&!window.confirm('Substituir o texto em elaboração pela sugestão?'))return false;
    if(!isEpochCurrent(epoch))return false;
    draftRef.current={...draftRef.current,text:suggested};
    setText(suggested);setAiDraftStamp(epoch);return true;
  };

  useEffect(() => {
    if (!focusRequest || focusRequest.contactId !== contactId) return;
    // Não cria mensagem, não contorna opt-out e não abre a janela Meta.
    composerRef.current?.focus();
  }, [focusRequest, contactId]);

  const dismissAnalysis=()=>{
    analysisRunRef.current=null;analysisVersionRef.current++;
    setAnalyzing(false);setAnalysis(null);setAnalysisError(false);setAnalyzedAt(null);
    setReview(emptyCrmSuggestionReview());setAnalysisInvalidated(false);
  };
  useLayoutEffect(()=>{
    const hadReview=Boolean(analysisRunRef.current||analyzedAt||analysisError);
    dismissAnalysis();
    if(hadReview)setAnalysisInvalidated(true);
    onSuggestionEpochChanged?.(contextEpoch);
  },[contextEpoch,onSuggestionEpochChanged]);
  useLayoutEffect(()=>()=>onSuggestionEpochChanged?.(null),[onSuggestionEpochChanged]);

  // CRM-COR-02: troca de contato descarta imediatamente sugestão e rascunho
  // do atendimento anterior, mesmo antes do histórico novo carregar.
  useEffect(() => {
    dismissAnalysis();
    setText('');
    setAttachment(null);
    setPortfolioScope(null);
    setFollowUpCycle(null);
    setAiDraftStamp(null);
    setAnalyzing(false);
    clearPostSaleOrderContext();
  }, [contactId]);

  // Quando o consumidor já sabe qual conversa exibir, pula a consulta de
  // descoberta. Limpa mensagens/metadados imediatamente para não exibir o
  // histórico da conversa anterior durante a troca de contato.
  useEffect(() => {
    setMessages([]);
    setConversationMeta(null);
    setLoading(true);
    if (knownConversationId) {
      setConversationId(knownConversationId);
    } else {
      setConversationId(null);
    }
  }, [contactId, knownConversationId]);

  // Se o consumidor já forneceu o opt-out em lote, atualiza o estado local
  // diretamente e evita a consulta isolada em contacts.
  useEffect(() => {
    if (knownCommercialOptOut !== undefined) {
      setCommercialOptOut(knownCommercialOptOut);
    }
  }, [contactId, knownCommercialOptOut]);

  useEffect(() => {
    if (knownCommercialOptOut !== undefined) return;
    let cancelled = false;
    supabase.from('contacts').select('commercial_opt_out').eq('id', contactId).maybeSingle()
      .then(({ data, error }) => {
        if (!cancelled && !error) setCommercialOptOut(Boolean(data?.commercial_opt_out));
      });
    return () => { cancelled = true; };
  }, [contactId, knownCommercialOptOut]);

  const changeFont = (delta: number) => {
    setFontSize((prev) => {
      const next = Math.min(MAX_FONT, Math.max(MIN_FONT, prev + delta));
      localStorage.setItem(CHAT_FONT_KEY, String(next));
      return next;
    });
  };

  // Localiza ou cria a conversa para este contato (fallback quando o
  // consumidor não fornece um conversationId conhecido).
  useEffect(() => {
    if (knownConversationId || conversationId) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { data: existing } = await supabase
        .from('service_conversations')
        .select('id,channel,funnel_stage,attendance_state,return_at,last_inbound_at,last_outbound_at')
        .eq('contact_id', contactId)
        .order('last_message_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (cancelled) return;
      if (existing?.id) {
        setConversationId(existing.id);
        setConversationMeta({
          channel: existing.channel ?? 'whatsapp',
          attendance_state: existing.attendance_state ?? null,
          return_at: existing.return_at ?? null,
          last_inbound_at: existing.last_inbound_at ?? null,
          last_outbound_at: existing.last_outbound_at ?? null,
        });
        const canonicalStage = normalizeCrmStage(funnelStage);
        if (existing.funnel_stage !== canonicalStage) {
          await supabase
            .from('service_conversations')
            .update({ funnel_stage: canonicalStage })
            .eq('id', existing.id);
        }
      } else {
        const { data: created, error } = await supabase
          .from('service_conversations')
          .insert({
            contact_id: contactId,
            contact_name: contactName || null,
            contact_handle: contactHandle || null,
            contact_avatar_url: contactAvatar || null,
            status: 'open',
            funnel_stage: normalizeCrmStage(funnelStage),
          })
          .select('id')
          .single();
        if (error) {
          toast.error('Erro ao iniciar conversa');
          setLoading(false);
          return;
        }
        if (!cancelled) {
          setConversationId(created.id);
          setConversationMeta({ channel: 'whatsapp', attendance_state: null, return_at: null, last_inbound_at: null, last_outbound_at: null });
        }
      }
    })();
    return () => { cancelled = true; };
  }, [knownConversationId, conversationId, contactId, contactName, contactHandle, contactAvatar, funnelStage]);

  // Carrega mensagens e realtime
  useEffect(() => {
    if (!conversationId) return;
    let cancelled = false;
    const load = async () => {
      // Conversas longas ultrapassam o teto padrão de linhas da API. Buscamos as
      // mensagens mais recentes (desc) e reordenamos, garantindo que o último
      // envio (inclusive de campanha) sempre apareça na conversa.
      const [{ data }, { data: freshConversation }] = await Promise.all([
        supabase
          .from('service_messages')
          .select('id, conversation_id, sender, content, is_ai_suggested, created_at, source, delivery_status, message_type, media_url, media_mime_type, media_filename, media_caption')
          .eq('conversation_id', conversationId)
          .order('created_at', { ascending: false })
          .limit(200),
        supabase
          .from('service_conversations')
          .select('channel,funnel_stage,attendance_state,return_at,last_inbound_at,last_outbound_at')
          .eq('id', conversationId)
          .maybeSingle(),
      ]);
      if (!cancelled) {
        setMessages(((data || []) as Message[]).slice().reverse());
        if (freshConversation) {
          setConversationMeta({
            channel: freshConversation.channel ?? 'whatsapp',
            attendance_state: freshConversation.attendance_state ?? null,
            return_at: freshConversation.return_at ?? null,
            last_inbound_at: freshConversation.last_inbound_at ?? null,
            last_outbound_at: freshConversation.last_outbound_at ?? null,
          });
          setClockNow(Date.now());
          // Sincroniza etapa canônica sem criar uma waterfall: o update é
          // disparado apenas se divergir e não bloqueia a UI.
          const canonicalStage = normalizeCrmStage(funnelStage);
          if (canonicalStage && freshConversation.funnel_stage !== canonicalStage) {
            void supabase
              .from('service_conversations')
              .update({ funnel_stage: canonicalStage })
              .eq('id', conversationId);
          }
        }
        setLoading(false);
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
      }
    };

    load();

    const ch = supabase
      .channel(`contact-chat-${conversationId}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'service_messages',
        filter: `conversation_id=eq.${conversationId}`,
      }, load)
      .subscribe();

    return () => { cancelled = true; supabase.removeChannel(ch); };
  }, [conversationId, funnelStage]);

  // F5.2.1 — contador do ciclo atual (somente leitura, não altera prioridade).
  useEffect(() => {
    let cancelled = false;
    loadFollowUpCycle(contactId, { lastInboundAt: conversationMeta?.last_inbound_at })
      .then((state) => { if (!cancelled) setFollowUpCycle(state); })
      .catch(() => { if (!cancelled) setFollowUpCycle(null); });
    return () => { cancelled = true; };
  }, [contactId, conversationMeta?.last_inbound_at, messages.length]);

  // B3: orientação visual não impeditiva, sem envio nem tarefa.
  const recentIdenticalReply = !sending && isRecentIdenticalCrmOutbound(text, messages);
  // R02: use only the current loaded conversation; never display an old contact's context.
  const commercialReferences = !loading && conversationId && (!knownConversationId || knownConversationId === conversationId)
    ? recentCommercialReferences(messages, conversationId, text) : [];

  const handleSend = async () => {
    if (sendInFlight.current || !conversationId || (!text.trim() && !attachment)) return;
    if (aiDraftStamp && !isEpochCurrent(aiDraftStamp)) {
      toast.error('A conversa mudou depois desta sugestão. Atualize a sugestão ou confirme que deseja manter seu texto.');
      return;
    }
    if (outboundBlocked) {
      toast.error('Este contato marcou que não deseja receber contato comercial. Remova o opt-out conscientemente antes de iniciar uma nova abordagem.');
      return;
    }
    if (metaWindowClosed) {
      toast.error(isInstagramConversation
        ? 'A janela de atendimento do Instagram está encerrada. Aguarde uma nova mensagem do cliente para responder.'
        : windowPresentation.state === 'unknown' ? 'Janela Meta não confirmada. Mensagem livre bloqueada; confira o canal.' : 'A janela de atendimento de 24 horas está encerrada. Abra o WhatsApp do contato ou use um template aprovado pela Meta.');
      return;
    }
    if (isInstagramConversation && attachment) {
      toast.error('O envio de anexos pelo Instagram ainda não está disponível nesta V1.');
      return;
    }
    sendInFlight.current = true;
    onSendingStateChange?.(true);
    draftRef.current = { ...draftRef.current, sending: true };
    setSending(true);
    const content = text.trim();
    let accepted = false;
    try {
      let mediaPayload: Record<string, string> = {};
      if (attachment) {
        const maxBytes = attachment.type.startsWith('image/') ? 5 * 1024 * 1024 : 16 * 1024 * 1024;
        if (attachment.size > maxBytes) {
          toast.error(`Arquivo excede o limite de ${maxBytes / 1024 / 1024} MB.`);
          return;
        }
        const mediaType = attachment.type.startsWith('image/') ? 'image'
          : attachment.type.startsWith('audio/') ? 'audio'
          : attachment.type.startsWith('video/') ? 'video' : 'document';
        const safeName = attachment.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const path = `whatsapp/outbound/${conversationId}/${crypto.randomUUID()}-${safeName}`;
        const { error: uploadError } = await supabase.storage.from('media').upload(path, attachment, { contentType: attachment.type, upsert: false });
        if (uploadError) throw uploadError;
        const mediaUrl = supabase.storage.from('media').getPublicUrl(path).data.publicUrl;
        mediaPayload = {
          media_url: mediaUrl, media_type: mediaType,
          media_mime_type: attachment.type, media_filename: attachment.name,
        };
      }
      const { data, error } = await supabase.functions.invoke(isInstagramConversation ? 'instagram-send' : 'whatsapp-send', {
        body: { conversation_id: conversationId, message: content, ...mediaPayload },
      });
      const response = data as {
        ok?: boolean;
        error?: string;
        automatic_follow_up_scheduled?: boolean | null;
        preserved_existing_obligation?: boolean;
      } | null;
      const errMsg =
        response?.error ??
        (error ? `Não foi possível enviar a mensagem pelo ${isInstagramConversation ? 'Instagram' : 'WhatsApp'}` : null);
      if (errMsg) {
        toast.error(errMsg);
        return;
      }
      if (response?.ok !== true) {
        toast.warning('Envio não confirmado. Confira o histórico antes de reenviar.');
        return;
      }
      accepted = true;
      // R04: o texto submetido não é mais rascunho após aceite do provedor.
      // A atualização de contexto/follow-up pode continuar sem exibir falso alerta.
      setText('');
      setAttachment(null);
      setAiDraftStamp(null);
      // Só registra na memória mensagens manuais minimamente descritivas.
      // Campanhas não passam por este painel e confirmações curtas não poluem
      // o contexto interpretativo.
      if (content.length >= 24 && !/^(ok|obrigad[oa]|bom dia|boa tarde|boa noite)[!. ]*$/i.test(content)) {
        refreshCrmLiveContext({
          contactId,
          type: 'outbound',
          occurredAt: new Date().toISOString(),
          summary: `Mensagem relevante enviada: ${content.slice(0, 240)}`,
        });
      }
      // A mensagem enviada consome apenas uma reativação já vencida. Uma
      // reativação futura permanece programada e não interfere no atendimento.
      try {
        await completeCrmReactivationIfDue(contactId);
      } catch (reactivationError) {
        console.warn('Mensagem enviada, mas não foi possível concluir a reativação:', reactivationError);
      }
      // F5.2.1 — só conta como tentativa quando é follow-up real (fora de campanha).
      try {
        const nextCycle = await registerFollowUpAttemptIfReal({
          contactId,
          mode: 'manual',
          attendanceState: conversationMeta?.attendance_state,
          returnAt: conversationMeta?.return_at,
          lastInboundAt: conversationMeta?.last_inbound_at,
          lastOutboundAt: conversationMeta?.last_outbound_at,
          preview: content ? (content.length > 80 ? `${content.slice(0, 80)}…` : content) : null,
        });
        setFollowUpCycle(nextCycle);
      } catch (followUpError) {
        console.warn('Mensagem enviada, mas o ciclo de follow-up não foi atualizado:', followUpError);
      }
      // C1-B: o Edge Function já confirmou a execução. A Inbox precisa
      // recarregar o estado independentemente do follow-up automático.
      try {
        await onOutboundConfirmed?.();
      } catch (refreshError) {
        // Falha de atualização visual NÃO significa falha do envio.
        console.warn('Mensagem enviada; atualização da Inbox indisponível:', refreshError);
      }
      if (response?.preserved_existing_obligation === true) {
        toast.success('Mensagem enviada · Próxima Ação preservada até você registrar o Resultado.');
      } else if (response?.automatic_follow_up_scheduled === true) {
        await onMessageSent?.(content);
      } else if (response?.automatic_follow_up_scheduled === false) {
        toast.success('Mensagem enviada · nenhum novo retorno automático foi criado.');
      } else {
        toast.success('Mensagem enviada.');
      }
    } catch {
      if (accepted) toast.warning('Mensagem aceita pelo provedor; atualização do atendimento pendente. Confira o histórico.');
      else toast.error('Envio não confirmado. Confira o histórico antes de reenviar.');
    } finally {
      sendInFlight.current = false;
      setSending(false);
      onSendingStateChange?.(false);
    }
  };

  // Garante que mensagens enviadas pelo WhatsApp do celular também retornem ao histórico.
  useEffect(() => {
    if (sessionStorage.getItem('whatsapp-sent-by-me-enabled') === 'true') return;
    supabase.functions.invoke('whatsapp-configure', { body: { action: 'enable_sent_by_me' } })
      .then(({ data, error }) => {
        if (!error && data?.ok) sessionStorage.setItem('whatsapp-sent-by-me-enabled', 'true');
      })
      .catch((error) => console.error('Falha ao configurar histórico do WhatsApp:', error));
  }, []);


  // F4.2/4.3/4.4/4.5 — Assistente CRM unificado: um único fluxo produz Resultado
  // sugerido, Próxima Ação canônica e resposta sugerida, a partir do mesmo
  // CrmAiContext. Nenhum efeito colateral: nada é gravado nem enviado.
  const canConsultLocally = Boolean(!loading && conversationId && knownConversationId===conversationId && conversationMeta?.channel==='whatsapp' && knownCommercialOptOut===false && !commercialOptOut && isCustomerReply && !latestReviewableAudio);
  const handleAnalyze = () => runAnalysis(false);
  const handleLocalConsultation = () => { if(canConsultLocally) void runAnalysis(true); };
  const runAnalysis = async (localOnly: boolean) => {
    onAssistantRequested?.();
    if(loading||!conversationId||(knownConversationId&&knownConversationId!==conversationId)||!isEpochCurrent(contextEpoch)||analysisRunRef.current)return;
    const requestedEpoch=contextEpoch;
    const run={};analysisRunRef.current=run;analysisVersionRef.current++;
    const isCurrent=()=>analysisRunRef.current===run&&isEpochCurrent(requestedEpoch);
    setReview(emptyCrmSuggestionReview());setAnalysisInvalidated(false);setAnalyzedAt(null);
    const analysisStartedAt = performance.now();
    setAnalyzing(true);
    setAnalysisError(false);
    setAnalysis(null);
    try {
      // A distinct sources object disables the first-use live-memory bootstrap.
      // No model invocation, new context memory, or commercial writer in local mode.
      const context = localOnly
        ? await buildCrmAiContext(contactId, conversationId, {...defaultCrmAiContextSources, loadLiveContext: undefined})
        : await buildCrmAiContext(contactId, conversationId);
      if (!isCurrent()) return;
      if (localOnly) {
        if (context.contact.id !== contactId || context.conversation?.id !== conversationId) throw new Error('Contexto divergente na consulta comercial');
        const reply = await suggestCrmReplyFromContext(context, {localOnly:true});
        if (!isCurrent()) return;
        setAnalysis({localConsultation:true, result:null, nextAction:null, reply, postSale:null, repurchase:null});
        setAnalyzedAt(requestedEpoch);
        return;
      }
      const [suggestion, repurchaseOrders, postSale] = await Promise.all([
        suggestCrmResultFromContext(context),
        loadRepurchaseOrders(contactId),
        loadPostSaleEligibility(contactId,new Date(),context.linkedOrderReference?.orderId),
      ]);
      if (!isCurrent()) return;
      const repurchase = calculateRepurchaseSignal(context, repurchaseOrders);
      // Reativação futura é um agendamento humano existente: não criamos uma
      // segunda chamada de ação visual para a mesma oportunidade.
      const eligibleRepurchase = hasFutureCrmReactivation(context) ? null : repurchase.status === 'none' ? null : repurchase;
      // F3-C — aplica a precedência já congelada na F3-B antes da apresentação:
      // recompra explícita > pós-venda elegível > recompra provável > nenhum sinal.
      const postSaleReview = getPostSaleDeliveryReview(postSale, context.messages)??getPostSaleScheduledReview(postSale,context.operational?.obligation);
      // Uma ocorrência de entrega exige conferência antes de sugerir abordagem
      // proativa; recompra explícita ainda pertence ao fluxo iniciado pelo cliente.
      const lifecycle = resolveCrmLifecycleOpportunity(
        postSaleReview ? null : withExistingPostSaleObligation(postSale,context.operational?.obligation),
        postSaleReview && eligibleRepurchase?.status !== 'explicit' ? null : eligibleRepurchase,
      );
      const visiblePostSale = lifecycle.kind === 'post_sale' ? lifecycle.postSale : null;
      const visibleRepurchase = lifecycle.kind === 'repurchase' ? lifecycle.repurchase : null;

      // O motor canônico é imediato e fornece a base para a resposta. A
      // explicação roda em paralelo com a resposta quando a ação já é
      // determinística. Em ambiguidade legítima, a IA apenas EXPLICA qual fato
      // ainda falta (barreira D3 no servidor): a Próxima Ação permanece null
      // até existir fato operacional adicional.
      const deterministicRecommendation = suggestion.code
        ? await recommendCrmNextAction(context, suggestion.code, { explain: false })
        : null;
      const result = suggestion.code ? { code: suggestion.code, label: suggestion.label } : null;
      const needsAiDisambiguation = deterministicRecommendation?.nextActionCode === null
        && deterministicRecommendation.candidates.length > 1;
      let recommendation: CrmNextActionRecommendation | null;
      let reply;

      if (needsAiDisambiguation) {
        recommendation = await recommendCrmNextAction(context, suggestion.code!, { explain: true });
        const decision = buildCrmCommunicationDecision(context, suggestion, recommendation);
        reply = await suggestCrmReplyFromContext(context, { result, nextAction: recommendation, decision, profile: DEFAULT_BUILDING_COMMUNICATION_PROFILE });
      } else {
        recommendation = suggestion.code
          ? await recommendCrmNextAction(context, suggestion.code, { explain: true })
          : null;
        const decision = buildCrmCommunicationDecision(context, suggestion, recommendation ?? deterministicRecommendation);
        reply = await suggestCrmReplyFromContext(context, { result, nextAction: recommendation ?? deterministicRecommendation, decision, profile: DEFAULT_BUILDING_COMMUNICATION_PROFILE });
      }

      if (!isCurrent()) return;
      const feedback=recognizeLinkedPostSaleFeedback(context);
      setAnalysis({ linkedFeedback:feedback&&feedback.code===suggestion.code&&feedback.code.match(/^CRM-RES-02[3-9]$/)?{code:feedback.code,orderId:feedback.orderId,number:feedback.number}:undefined, simpleConfirmationCandidate: Boolean(reply && isCrmSimpleConfirmationCandidate({
        inbound: context.messages.at(-1)?.direction==='inbound' ? context.messages.at(-1)!.content : '',
        previousOutbound: context.messages.at(-2)?.direction==='outbound' ? context.messages.at(-2)!.content : '',
        noReplySuggested: reply.reply===null && reply.intent==='none',
        hasOpenCommitment: Boolean(context.tasks.length || context.conversation?.returnAt || recommendation?.nextActionCode || visiblePostSale || visibleRepurchase || postSaleReview),
        hasNewResult: Boolean(suggestion.code || suggestion.tentativeCode),
      })), result: suggestion, nextAction: recommendation, reply, replyPresentation: summarizeCrmAssistantReply(context, reply), postSale: visiblePostSale, postSaleReview, repurchase: visibleRepurchase });
      // Carimbo do contexto usado: qualquer mudança posterior invalida a análise.
      setAnalyzedAt(requestedEpoch);
      if (isCrmAiPerformanceLoggingEnabled()) {
        console.debug('[CRM IA] análise completa', { totalMs: Math.round(performance.now() - analysisStartedAt) });
      }
    } catch (error) {
      if (isCurrent()) {
        console.error('crm-ai-assistant:', error);
        setAnalysisError(classifyCrmAnalysisFailure(error));
      }
    } finally {
      if(analysisRunRef.current===run){analysisRunRef.current=null;if(mountedRef.current)setAnalyzing(false)}
    }
  };

  // S4 Lote A: preparation on the selected, fully loaded conversation only.
  // The existing epoch and review flow still owns all suggestions. No writes,
  // automatic draft replacement, background queue or outbound effects.
  const lastAutomaticMessage=messages[messages.length-1];
  const automaticLocalReason = !claimAutomaticPreparation ? automaticPreparationReason ?? 'Preparação automática indisponível neste atendimento.'
    : loading || !conversationMeta ? 'Aguardando carregamento do contexto.'
    : sending || analyzing || analysisRunRef.current ? 'Operação ou análise em andamento.'
    : analyzedAt ? 'Análise já realizada neste contexto.'
    : analysisError || analysisInvalidated ? 'Análise requer revisão manual.'
    : text.trim() || attachment || focusRequest?.prepareAssistant ? 'Há preparação manual em andamento.'
    : !conversationId || knownConversationId!==conversationId || !isEpochCurrent(contextEpoch) ? 'Aguardando confirmação da conversa atual.'
    : commercialOptOut || knownCommercialOptOut!==false ? 'Restrição comercial ou estado não confirmado.'
    : metaWindowClosed || windowEvidenceMismatch ? 'Janela do canal fechada ou não confirmada.'
    : !lastAutomaticMessage || lastAutomaticMessage.conversation_id!==conversationId || lastAutomaticMessage.sender!=='customer' || lastAutomaticMessage.message_type!=='text' || !lastAutomaticMessage.content.trim() ? 'Última mensagem não é um texto recebido elegível.'
    : null;
  const [automaticClaimRefused,setAutomaticClaimRefused]=useState<string|null>(null);
  const automaticMessageKey=JSON.stringify([conversationId,lastAutomaticMessage?.id]);
  useEffect(() => {
    if (automaticLocalReason || !claimAutomaticPreparation || !conversationId || !lastAutomaticMessage) return;
    if (!claimAutomaticPreparation(conversationId,lastAutomaticMessage.id)) {
      setAutomaticClaimRefused(automaticMessageKey);return;
    }
    setAutomaticClaimRefused(null);
    void handleAnalyze();
    // Same existing analysis flow; claims prevent repeated attempts on rerender.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [automaticLocalReason, automaticMessageKey, claimAutomaticPreparation, loading, sending, analyzing, analyzedAt, analysisError, analysisInvalidated,
    text, attachment, focusRequest, conversationId, knownConversationId, commercialOptOut,
    knownCommercialOptOut, metaWindowClosed, windowEvidenceMismatch, conversationMeta, messages, contextEpoch]);

  // F3-A: o operador solicitou explicitamente preparar a resposta.
  // Reaproveita o Assistente existente (sob demanda), sem preencher ou enviar
  // mensagem automaticamente e sem transportar solicitação a outro contato.
  useEffect(() => {
    if (!focusRequest?.prepareAssistant || loading || !conversationId
      || focusRequest.contactId !== contactId
      || focusRequest.conversationId !== conversationId) return;
    const requestKey = `${contactId}|${conversationId}|${focusRequest.id}`;
    if (analyzedRequestKeyRef.current === requestKey) return;
    analyzedRequestKeyRef.current = requestKey;
    onPreparationHandled?.(focusRequest.id);
    void handleAnalyze();
    // A solicitação é consumida uma única vez; novas mensagens invalidam
    // a análise via contextStamp existente e não disparam uma nova análise.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest, contactId, conversationId, loading]);


  return (
    <div className={`flex flex-col ${heightClassName ?? 'h-[60vh] min-h-[400px]'}`}>
      <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
        {loading ? (
          <div className="flex items-center justify-center h-full">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-muted-foreground text-xs gap-2">
            <MessageCircle className="h-8 w-8 opacity-30" />
            <p>Nenhuma mensagem ainda</p>
            <p className="text-[10px] opacity-70">Envie a primeira mensagem ou registre uma recebida</p>
          </div>
        ) : (
          messages.map((m) => {
            const isAgent = m.sender === 'agent';
            const isAi = m.sender === 'ai_suggestion';
            const isMediaMessage = ['image', 'audio', 'video', 'document'].includes(m.message_type);
            const providerEvent = getCrmProviderEventPresentation(m.message_type, m.content);
            const privateEntry = CRM_PRIVATE_DOCUMENT_PILOT_ENABLED && !!onDocumentEvidenceChange && conversationMeta?.channel === 'whatsapp' && !!conversationId && conversationId === m.conversation_id && (!knownConversationId || knownConversationId === conversationId) && canReviewPrivateConversationAttachment(m);
            const historicalEntry = CRM_PRIVATE_DOCUMENT_PILOT_ENABLED && !!onDocumentEvidenceChange && conversationMeta?.channel === 'whatsapp' && !!conversationId && conversationId === m.conversation_id && (!knownConversationId || knownConversationId === conversationId) && !!historicalAttachmentReference(import.meta.env.VITE_SUPABASE_URL,m);
            return (
              <div key={m.id} className={`flex ${isAgent ? 'justify-end' : 'justify-start'}`}>
                <div
                  style={{ fontSize: `${fontSize}px`, lineHeight: 1.45 }}
                  className={`max-w-[80%] rounded-lg px-3 py-2 whitespace-pre-wrap ${
                    isAgent
                      ? 'bg-primary text-primary-foreground'
                      : isAi
                      ? 'bg-amber-100 dark:bg-amber-900/30 border border-amber-300 dark:border-amber-700'
                      : 'bg-muted'
                  }`}
                >

                  {isAi && <div className="text-[10px] font-semibold mb-1 opacity-70">💡 Sugestão da IA</div>}
                  {m.media_url && m.message_type === 'image' && (
                    <a href={m.media_url} target="_blank" rel="noreferrer" className="block mb-1">
                      <img src={m.media_url} alt={m.media_caption || 'Imagem recebida'} className="max-h-72 rounded-md object-contain" loading="lazy" />
                    </a>
                  )}
                  {m.media_url && ['audio','ptt','voice'].includes(m.message_type) && (
                    <audio controls preload="metadata" className="mb-1 max-w-full" src={m.media_url}>
                      Seu navegador não conseguiu reproduzir este áudio.
                    </audio>
                  )}
                  {conversationMeta?.channel==='whatsapp'&&conversationId&&conversationId===m.conversation_id&&(!knownConversationId||knownConversationId===conversationId)&&audioAttachmentReference(import.meta.env.VITE_SUPABASE_URL,m)&&(
                    <CrmAudioReview key={'audio|'+contactId+'|'+conversationId+'|'+m.id} scope={{contactId,conversationId,messageId:m.id}} onEvidence={onAudioEvidence} active={sameAudioScope(audioEvidence,{contactId,conversationId,messageId:m.id})}/>
                  )}
                  {m.media_url && m.message_type === 'video' && (
                    <video ref={element=>{if(element)videoPlayers.current.set(m.id,element);else videoPlayers.current.delete(m.id)}} controls preload="metadata" className="mb-1 max-h-72 max-w-full rounded-md" src={m.media_url} />
                  )}
                  {conversationMeta?.channel==='whatsapp'&&conversationId&&conversationId===m.conversation_id&&(!knownConversationId||knownConversationId===conversationId)&&audioAttachmentReference(import.meta.env.VITE_SUPABASE_URL,m,'video')&&(
                    <CrmAudioReview key={'video|'+contactId+'|'+conversationId+'|'+m.id} mode="video" scope={{contactId,conversationId,messageId:m.id}} onEvidence={onAudioEvidence} active={sameAudioScope(videoEvidence,{contactId,conversationId,messageId:m.id})} getVideoTime={()=>{const player=videoPlayers.current.get(m.id);return player&&player.readyState>=1?player.currentTime:null}}/>
                  )}
                  {m.media_url && !['image', 'audio', 'ptt', 'voice', 'video'].includes(m.message_type) && (
                    <a href={m.media_url} target="_blank" rel="noreferrer" className="mb-1 flex items-center gap-1 underline underline-offset-2">
                      <FileText className="h-4 w-4" /> {m.media_filename || 'Abrir anexo'}
                    </a>
                  )}
                  {historicalEntry && conversationId && (
                    <CrmPrivateDocumentPilot key={'historical|'+contactId+'|'+conversationId+'|'+m.id}
                      contactId={contactId} conversationId={conversationId} messageId={m.id} imageHint={m.message_type==='image' && ['image/png','image/jpeg'].includes((m.media_mime_type??'').split(';')[0].trim().toLowerCase())}
                      historical entryPoint="conversation" onDocumentEvidenceChange={onDocumentEvidenceChange} />
                  )}
                  {privateEntry && conversationId && (
                    <CrmPrivateDocumentPilot key={contactId+'|'+conversationId+'|'+m.id}
                      contactId={contactId} conversationId={conversationId} messageId={m.id} imageHint={m.message_type==='image' && ['image/png','image/jpeg'].includes((m.media_mime_type??'').split(';')[0].trim().toLowerCase())}
                      entryPoint="conversation" onDocumentEvidenceChange={onDocumentEvidenceChange}
                      fallback={whatsappUrl && <a href={whatsappUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2"><ExternalLink className="h-3 w-3" /> Abrir este contato no WhatsApp</a>} />
                  )}
                  {!privateEntry && !m.media_url && isMediaMessage && (
                    <div className="mb-1 rounded border border-dashed border-current/25 px-2 py-1.5 text-[11px] opacity-85">
                      <div>Mídia recebida, mas o arquivo não está disponível no CRM.</div>
                      {whatsappUrl && (
                        <a href={whatsappUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 underline underline-offset-2">
                          <ExternalLink className="h-3 w-3" /> Abrir este contato no WhatsApp
                        </a>
                      )}
                    </div>
                  )}
                  {providerEvent ? <div><div className="font-semibold text-xs">{providerEvent.label}</div>{providerEvent.body && <div>{providerEvent.body}</div>}{providerEvent.limitation && <div className="text-xs opacity-80">{providerEvent.limitation}</div>}</div> : (!m.media_url || Boolean(m.media_caption)) && <div>{m.media_caption || m.content}</div>}
                  {isAgent && (
                    <div className="text-[9px] mt-1 opacity-70">
                      {m.source === 'mobile'
                        ? 'Enviado pelo celular'
                        : m.source === 'crm'
                        ? 'Enviado pelo CRM'
                        : `Enviado pelo ${isInstagramConversation ? 'Instagram' : 'WhatsApp'}`}
                      {m.delivery_status === 'failed' ? ' · Falhou' : m.delivery_status === 'pending' ? ' · Enviando' : ''}
                    </div>
                  )}
                  <div className={`text-[10px] mt-1 opacity-60`}>
                    {format(parseISO(m.created_at), "dd/MM HH:mm", { locale: ptBR })}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <div className="border-t pt-1.5 mt-1.5 space-y-1.5 bg-background/95">
        {/* F4.5 — card único do Assistente CRM (compacto, só aparece sob demanda). */}
        <CrmAssistantPortal target={assistantPortalTarget}>
          {canConsultLocally && <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={analyzing||sending} onClick={handleLocalConsultation}>Consultar sem IA</Button>}
          {automaticPreparationReason!==undefined && <p className="text-xs text-muted-foreground" role="status">Preparação automática: {automaticLocalReason ?? (automaticClaimRefused===automaticMessageKey?'Tentativa já utilizada ou limite da sessão atingido.':'Atendimento elegível para preparação.')}</p>}
          {analysis && analyzedAt===contextEpoch && !analyzing && !analysisError && (
            <section className="rounded-md border p-2 text-xs space-y-1" aria-label="Prévia consultiva de execução controlada">
              <p className="font-medium">Execução controlada · somente avaliação</p>
              {analysis.simpleConfirmationCandidate && <p className="font-medium">Possível confirmação simples sem resposta necessária — conferir histórico. A fila e as obrigações permanecem inalteradas.</p>}
              {!analysis.reply?.reply ? <p>Nenhuma resposta preparada nesta análise. {analysis.reply?.reason}</p>
                : loading || !conversationId || knownConversationId!==conversationId || !conversationMeta || commercialOptOut || knownCommercialOptOut!==false || outboundBlocked || metaWindowClosed || windowEvidenceMismatch
                  ? <p>Conferir contexto, canal, janela e restrição comercial antes de prosseguir.</p>
                  : sending || attachment || text.trim() || latestReviewableAudio
                    ? <p>Revisar edição, anexo, mídia ou envio em andamento antes de prosseguir.</p>
                    : isRecentIdenticalCrmOutbound(analysis.reply.reply,messages,new Date(clockNow))
                      ? <p>Resposta semelhante a envio recente: conferir histórico antes de repetir.</p>
                      : <p>Resposta disponível para revisão humana; utilize a preparação existente do Assistente.</p>}
              <p className="text-muted-foreground">Esta prévia não autoriza envio automático, Resultado ou tarefa. Nenhuma execução automática está habilitada por este componente.</p>
            </section>
          )}
          <CrmAssistantCard
          analyzing={analyzing}
          documentEvidence={documentEvidence?.contactId===contactId && documentEvidence.conversationId===conversationId ? documentEvidence : null}
          audioEvidence={audioEvidence}
          videoEvidence={videoEvidence}
          onDismissAudioEvidence={()=>{if(audioEvidence)onAudioEvidence(audioEvidence,null)}}
          onDismissVideoEvidence={()=>{if(videoEvidence)onAudioEvidence(videoEvidence,null)}}
          documentContactType={documentContactType}
          documentMessages={messages}
          onDismissDocumentEvidence={onDismissDocumentEvidence}
          reviewedGuidance={reviewedGuidance}
          audioReviewPriority={latestReviewableAudio?(audioEvidence?.messageId===latestReviewableAudio?'reviewed':'pending'):undefined}
          onPrepareReviewedReply={()=>{if(!reviewedGuidance.draft||loading||commercialOptOut||outboundBlocked||metaWindowClosed||!isCustomerReply||!prepareSuggestedDraft(reviewedGuidance.draft,contextEpoch))return;composerRef.current?.focus();toast.success('Rascunho local baseado na mídia — revise antes de enviar');}}
          analysis={analyzedAt===contextEpoch?analysis:null}
          error={Boolean(analysisError)}
          errorKind={analysisError||undefined}
          invalidated={analysisInvalidated}
          review={review}
          onRejectSuggestion={kind=>{if(reviewIsCurrent())setReview(v=>decideCrmSuggestion(v,kind,'rejected'))}}
          onPrepareNextAction={onUseSuggestedResult?()=>{
            const action=analysis?.nextAction;
            if(!reviewIsCurrent()||!action||!canPrepareCrmNextActionReview(review,analysis?.result?.code,action))return;
            const epoch=contextEpoch;
            onUseSuggestedResult(action.resultCode,createCrmSuggestionHandoff({contextCurrent:()=>isEpochCurrent(epoch),analysisCurrent:reviewIsCurrent,accepted:()=>{if(analysis?.linkedFeedback?.code===action.resultCode&&conversationId)setPostSaleOrderContext({contactId,conversationId,orderId:analysis.linkedFeedback.orderId,resultCode:analysis.linkedFeedback.code});setReview(v=>decideCrmSuggestion(v,'nextAction','prepared'));}}));
          }:undefined}
          onUseResult={onUseSuggestedResult?(code)=>{
            if(!reviewIsCurrent()||review.result!=='pending')return;
            const epoch=contextEpoch;
            onUseSuggestedResult(code,createCrmSuggestionHandoff({contextCurrent:()=>isEpochCurrent(epoch),analysisCurrent:reviewIsCurrent,accepted:()=>{if(analysis?.linkedFeedback?.code===code&&conversationId)setPostSaleOrderContext({contactId,conversationId,orderId:analysis.linkedFeedback.orderId,resultCode:analysis.linkedFeedback.code});setReview(v=>decideCrmSuggestion(v,'result','prepared'));}}));
          }:undefined}
          onUseReply={reply=>{
            if(latestReviewableAudio)return;
            if(analysis?.localConsultation && (!canConsultLocally || outboundBlocked || metaWindowClosed || windowEvidenceMismatch || sending))return;
            if(!reviewIsCurrent()||review.reply!=='pending'||!prepareSuggestedDraft(reply,contextEpoch))return;
            setReview(v=>decideCrmSuggestion(v,'reply','prepared'));composerRef.current?.focus();
            toast.success('Resposta no campo de mensagem — revise e envie');
          }}
          onDismiss={dismissAnalysis}
          onRetry={handleAnalyze}
          onPreparePostSale={async () => {
            const requestedEpoch=contextEpoch;const requestedVersion=analysisVersionRef.current;const isCurrent=()=>isEpochCurrent(requestedEpoch)&&analysisVersionRef.current===requestedVersion;if(!reviewIsCurrent())return;
            try {
              const context = await buildCrmAiContext(contactId, conversationId);
              if (!isCurrent()) return;
              const fresh=await loadPostSaleEligibility(contactId,new Date(),context.linkedOrderReference?.orderId);
              if(!isCurrent())return;
              if(!fresh.eligible||fresh.orderId!==analysis?.postSale?.orderId){
                toast.message('O pedido ou a elegibilidade mudou. Atualize a análise antes de preparar o pós-venda.');
                return;
              }
              const scheduledReview=getPostSaleScheduledReview(fresh,context.operational?.obligation);
              if(scheduledReview){toast.message(scheduledReview);return;}
              const authorization = evaluatePostSaleApproach(fresh, {
                optOut: context.contact.optOut,
                conversationState: context.conversation?.state ?? null,
                needsReply: context.conversation?.needsReply ?? false,
                lastInboundAt: context.conversation?.lastInboundAt ?? null,
                lastOutboundAt: context.conversation?.lastOutboundAt ?? null,
                messages: context.messages,
              });
              if (!authorization.allowed) {
                toast.message(authorization.reason);
                return;
              }
              const reply=preparePostSaleCheckIn(fresh,context.linkedOrderReference);
              if(!reply){toast.message('Não há uma mensagem adequada para sugerir agora.');return;}
              if(!isCurrent()||!prepareSuggestedDraft(reply,requestedEpoch))return;
              const postSaleOrderId = fresh.orderId?.trim();
              if (postSaleOrderId && conversationId) {
                setPostSaleOrderContext({ contactId, conversationId, orderId: postSaleOrderId });
              }
              toast.success('Mensagem de pós-venda no campo — revise antes de enviar');
            } catch (error) {
              console.warn('Não foi possível preparar sugestão de pós-venda:', error);
              toast.error('Não foi possível preparar a mensagem agora.');
            }
          }}
          onPrepareRepurchase={async () => {
            const requestedEpoch=contextEpoch;const requestedVersion=analysisVersionRef.current;const isCurrent=()=>isEpochCurrent(requestedEpoch)&&analysisVersionRef.current===requestedVersion;if(!reviewIsCurrent())return;
            try {
              const context = await buildCrmAiContext(contactId, conversationId);
              if (!isCurrent()) return;
              const decision = {
                ...buildCrmCommunicationDecision(context, null, null),
                commercialIntent: 'repurchase' as const,
                responsibility: 'operator' as const,
                decisionState: 'action_required' as const,
                shouldReply: true,
                reason: analysis?.repurchase?.reason ?? 'Oportunidade de recompra identificada.',
              };
              const reply = await suggestCrmReplyFromContext(context, { decision, profile: DEFAULT_BUILDING_COMMUNICATION_PROFILE });
              if (!reply.reply) {
                toast.message('Não há uma mensagem adequada para sugerir agora.');
                return;
              }
              if (!isCurrent()) return;
              if(!prepareSuggestedDraft(reply.reply,requestedEpoch))return;
              toast.success('Mensagem sugerida no campo — revise antes de enviar');
            } catch (error) {
              console.warn('Não foi possível preparar sugestão de recompra:', error);
              toast.error('Não foi possível preparar a mensagem agora.');
            }
          }}
          />
        </CrmAssistantPortal>

        {followUpCycle && getFollowUpCycleLabel(followUpCycle) && (
          <p className="px-1 text-[10px] text-muted-foreground">
            🔁 {getFollowUpCycleLabel(followUpCycle)}
          </p>
        )}
        {getFollowUpLimitNotice(followUpCycle) && (
          <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
            <p><strong className="font-medium">{getFollowUpLimitNotice(followUpCycle)!.title}.</strong>{' '}{getFollowUpLimitNotice(followUpCycle)!.hint}</p>
            {(onScheduleManualFollowUp || onRegisterManualResult) && (
              <div className="flex flex-wrap gap-1.5">
                <Button type="button" size="sm" variant="outline" className="h-7 border-amber-300 bg-transparent px-2 text-[10px] text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:text-amber-200 dark:hover:bg-amber-900/40" onClick={() => toast.success('Atendimento mantido aguardando o cliente.')}>Manter aguardando</Button>
                {onScheduleManualFollowUp && <Button type="button" size="sm" variant="outline" className="h-7 border-amber-300 bg-transparent px-2 text-[10px] text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:text-amber-200 dark:hover:bg-amber-900/40" onClick={onScheduleManualFollowUp}>Programar novo contato</Button>}
                {onRegisterManualResult && <Button type="button" size="sm" variant="outline" className="h-7 border-amber-300 bg-transparent px-2 text-[10px] text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:text-amber-200 dark:hover:bg-amber-900/40" onClick={onRegisterManualResult}>Registrar Resultado</Button>}
              </div>
            )}
          </div>
        )}
        {aiDraftStale && !sending && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
            <span><strong>Sugestão da IA desatualizada.</strong> A conversa mudou depois que este texto foi preparado.</span>
            <div className="flex gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 border-amber-300 bg-transparent px-2 text-[10px] dark:border-amber-800"
                onClick={() => {
                  void handleAnalyze();
                }}
                disabled={analyzing}
              >
                Atualizar sugestão
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 border-amber-300 bg-transparent px-2 text-[10px] dark:border-amber-800"
                onClick={() => {
                  setAiDraftStamp(null);
                  toast.message('Texto mantido por decisão do operador.');
                }}
              >
                Manter meu texto
              </Button>
            </div>
          </div>
        )}
        {commercialOptOut && (
          <p className="rounded-md border border-destructive/25 bg-destructive/5 px-2 py-1.5 text-[11px] text-destructive">
            {isCustomerReply
              ? 'Opt-out comercial ativo: resposta ao contato iniciado pelo cliente permitida.'
              : 'Este contato não deseja contato comercial. Remova o opt-out no detalhe antes de iniciar nova abordagem.'}
          </p>
        )}
        {windowEvidenceMismatch && (
          <div role="status" className="rounded-md border px-2 py-1.5 text-[11px] space-y-1">
            <p>A informação da janela na fila difere da leitura da conversa. Confira a atualização; o servidor continua sendo a autoridade para envio.</p>
            {onWindowRefreshRequested && <Button type="button" size="sm" variant="outline" className="h-6 text-[11px]" onClick={() => void onWindowRefreshRequested()}>Atualizar fila</Button>}
          </div>
        )}
        {metaWindowClosed && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
            <span>{isInstagramConversation
              ? 'A janela de atendimento do Instagram está encerrada. Aguarde uma nova mensagem do cliente para responder.'
              : windowPresentation.state === 'unknown' ? 'Janela Meta de 24h não confirmada · mensagem livre pelo CRM está bloqueada.' : 'Janela Meta de 24h encerrada · mensagem livre pelo CRM está bloqueada.'}</span>
            {whatsappUrl && (
              <a href={whatsappUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline underline-offset-2">
                <ExternalLink className="h-3 w-3" /> Abrir WhatsApp
              </a>
            )}
          </div>
        )}
        {whatsappUrl && (commercialOptOut || metaWindowClosed) && (
          <p className="text-[11px] text-muted-foreground" role="status">
            {CRM_EXTERNAL_WHATSAPP_NOTICE}
          </p>
        )}
        {attachment && (
          <div className="flex items-center gap-2 rounded-md border bg-muted/50 px-2 py-1 text-xs">
            {attachment.type.startsWith('audio/') ? <Mic className="h-3.5 w-3.5" /> : attachment.type.startsWith('video/') ? <Video className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
            <span className="min-w-0 flex-1 truncate">{attachment.name}</span>
            <span className="text-[10px] text-muted-foreground">{(attachment.size / 1024 / 1024).toFixed(1)} MB</span>
            <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => setAttachment(null)} disabled={sending} aria-label="Remover anexo"><X className="h-3 w-3" /></Button>
          </div>
        )}
        {commercialReferences.length > 0 && (
          <details className="rounded-md border border-amber-200 bg-amber-50/50 px-2 py-1 text-[11px] dark:border-amber-900 dark:bg-amber-950/20" open={commercialReferences.length === 1 ? true : undefined}>
            <summary className="cursor-pointer font-medium">Referências comerciais já enviadas · confira antes de editar ou enviar</summary>
            <p className="text-muted-foreground">Trechos da conversa atual; menções não equivalem a compromisso confirmado. Alterações legítimas continuam permitidas.</p>
            {commercialReferences.map(({ message, kinds }) => (
              <div key={message.id} className="mt-1 border-t pt-1">
                <p className="font-medium">{kinds.join(' · ')} · Operador · {format(parseISO(message.created_at!), 'dd/MM/yyyy HH:mm', { locale: ptBR })}</p>
                <p className="max-h-24 overflow-auto whitespace-pre-wrap break-words">{message.content}</p>
              </div>
            ))}
          </details>
        )}
        {recentIdenticalReply && !attachment && (
          <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
            Uma mensagem igual foi enviada por este atendimento nas últimas 24h. Confira antes de reenviar; o envio continua disponível.
          </p>
        )}
        {portfolioScope===JSON.stringify([contactId,conversationId])&&conversationId&&<CrmCommercialPortfolio key={portfolioScope} open={true} onClose={()=>setPortfolioScope(null)} canAttach={!loading&&!sending&&!attachment&&!outboundBlocked&&!metaWindowClosed&&conversationMeta?.channel==='whatsapp'} onAttach={file=>{if(!mountedRef.current||loading||sendInFlight.current||draftRef.current.attachment||outboundBlocked||metaWindowClosed||conversationMeta?.channel!=='whatsapp'||(knownConversationId&&knownConversationId!==conversationId))return false;draftRef.current={...draftRef.current,attachment:true};setAttachment(file);toast.success('Portfólio anexado ao rascunho. Revise a mensagem e envie.');return true}}/>}
        <div className="flex items-end gap-1">
          <input ref={fileInputRef} type="file" className="hidden" accept="image/*,audio/*,video/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt" onChange={(event) => setAttachment(event.target.files?.[0] || null)} />
          {!isInstagramConversation && <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={() => fileInputRef.current?.click()} disabled={sending || !conversationId || outboundBlocked || metaWindowClosed} title="Anexar imagem, áudio, vídeo ou documento"><Paperclip className="h-4 w-4" /></Button>}
          {conversationMeta?.channel==='whatsapp'&&<Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label="Portfólio comercial" title="Preparar portfólio comercial" disabled={loading||sending||!!attachment||!conversationId||outboundBlocked||metaWindowClosed} onClick={()=>setPortfolioScope(JSON.stringify([contactId,conversationId]))}><BookOpen className="h-4 w-4"/></Button>}
          {whatsappUrl && (
            <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" asChild title="Abrir este contato no WhatsApp">
              <a href={whatsappUrl} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" /></a>
            </Button>
          )}
          {/* F4.4 — Assistente CRM único: Resultado + Próxima Ação + Resposta sugerida. */}
          <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={handleAnalyze} disabled={analyzing || loading || !conversationId} title="Assistente CRM (resultado, próxima ação e resposta sugerida)">
            {analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <BrainCircuit className="h-4 w-4" />}
          </Button>
          <Textarea
            ref={composerRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Digite uma mensagem…"
            rows={1}
            className="resize-none min-h-[36px] max-h-28 py-2"
            style={{ fontSize: `${fontSize}px` }}
            disabled={outboundBlocked || sending}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
          />
          <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={() => changeFont(-1)} disabled={fontSize <= MIN_FONT} title="Diminuir texto das mensagens"><AArrowDown className="h-4 w-4" /></Button>
          <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={() => changeFont(1)} disabled={fontSize >= MAX_FONT} title="Aumentar texto das mensagens"><AArrowUp className="h-4 w-4" /></Button>
          <Button size="icon" className="h-8 w-8 shrink-0" onClick={handleSend} disabled={sending || aiDraftStale || outboundBlocked || metaWindowClosed || (!text.trim() && !attachment) || !conversationId} title={aiDraftStale ? 'Sugestão desatualizada — atualize ou mantenha conscientemente o texto' : metaWindowClosed ? (isInstagramConversation || windowPresentation.state === 'closed' ? 'Janela Meta de 24h encerrada' : 'Janela Meta não confirmada') : 'Enviar'}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
      </div>
    </div>
  );
}
