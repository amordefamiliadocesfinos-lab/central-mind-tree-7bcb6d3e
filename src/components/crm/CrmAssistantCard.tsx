import { describeCrmDocumentContext, summarizeCrmDocumentItems, structureCrmDocumentFields, type CrmDocumentContextMessage, type CrmDocumentAssistantEvidence } from '@/lib/crm/privateDocumentAssistantEvidence';
import { Button } from '@/components/ui/button';
import type { CrmAudioEvidence } from '@/lib/crm/audioReview';
import { formatVideoTime } from '@/lib/crm/videoReview';
import type { ReviewedMediaGuidance } from '@/lib/crm/reviewedMediaGuidance';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useEffect, useState } from 'react';
import { canPrepareCrmNextActionReview, type CrmSuggestionReview } from '@/lib/crm/suggestionReview';
import type { CrmResultSuggestion, CrmAnalysisFailure } from '@/lib/crm/aiResultSuggestion';
import type { CrmNextActionRecommendation } from '@/lib/crm/aiNextActionRecommendation';
import type { CrmReplySuggestion } from '@/lib/crm/aiReplySuggestion';
import type { CrmAssistantReplyPresentation } from '@/lib/crm/assistantReplyProvenance';
import type { PostSaleEligibilitySignal } from '@/lib/crm/postSale';
import type { RepurchaseSignal } from '@/lib/crm/repurchase';

/**
 * FRENTE 4.5 — Card único do Assistente CRM.
 * Apenas apresentação: não chama IA, não grava nada, não envia mensagem.
 * Estados tratados: analisando, sugestão pronta, sem sugestão suficiente, erro controlado.
 */
export interface CrmAssistantAnalysis {
  localConsultation?: boolean;
  linkedFeedback?: {code:string;orderId:string;number:string};
  simpleConfirmationCandidate?: boolean;
  result: CrmResultSuggestion | null;
  nextAction: CrmNextActionRecommendation | null;
  reply: CrmReplySuggestion | null;
  replyPresentation?: CrmAssistantReplyPresentation | null;
  postSale: PostSaleEligibilitySignal | null;
  postSaleReview?: string | null;
  repurchase: RepurchaseSignal | null;
}

interface CrmAssistantCardProps {
  analyzing: boolean;
  documentEvidence?: CrmDocumentAssistantEvidence | null;
  audioEvidence?: CrmAudioEvidence | null;
  onDismissAudioEvidence?:()=>void;
  videoEvidence?: CrmAudioEvidence | null;
  onDismissVideoEvidence?:()=>void;
  documentContactType?: string | null;
  documentMessages?: CrmDocumentContextMessage[];
  onDismissDocumentEvidence?: () => void;
  reviewedGuidance?:ReviewedMediaGuidance;
  audioReviewPriority?:'pending'|'reviewed';
  onPrepareReviewedReply?:()=>void;
  analysis: CrmAssistantAnalysis | null;
  error: boolean;
  errorKind?: CrmAnalysisFailure;
  invalidated?: boolean;
  review?: CrmSuggestionReview;
  onRejectSuggestion?: (kind:keyof CrmSuggestionReview)=>void;
  onUseResult?: (resultCode: string) => void;
  onPrepareNextAction?: () => void;
  onUseReply: (reply: string) => void;
  onDismiss: () => void;
  onRetry: () => void;
  onPreparePostSale?: () => void;
  onPrepareRepurchase?: () => void;
}

export function CrmAssistantCard({
  analyzing, analysis, error, errorKind, invalidated, review, onRejectSuggestion, documentEvidence, documentContactType, documentMessages = [], onDismissDocumentEvidence, audioEvidence, onDismissAudioEvidence, videoEvidence, onDismissVideoEvidence, reviewedGuidance, audioReviewPriority, onPrepareReviewedReply, onUseResult, onPrepareNextAction, onUseReply, onDismiss, onRetry, onPreparePostSale, onPrepareRepurchase,
}: CrmAssistantCardProps) {
  const [showProfileHelp, setShowProfileHelp] = useState(false);
  const [showRepurchaseDetails, setShowRepurchaseDetails] = useState(false);
  const [repurchaseDismissed, setRepurchaseDismissed] = useState(false);
  useEffect(() => {
    setRepurchaseDismissed(false);
    setShowRepurchaseDetails(false);
  }, [analysis?.repurchase?.reason]);
  if (!analyzing && !analysis && !error && !documentEvidence && !audioEvidence && !videoEvidence && !invalidated) return null;

  const itemSummary = documentEvidence ? summarizeCrmDocumentItems(documentEvidence) : null;
  const commercialSections = documentEvidence ? structureCrmDocumentFields(documentEvidence) : [];
  const documentContext = documentEvidence ? describeCrmDocumentContext(documentEvidence,documentContactType,documentMessages) : null;
  const currency = (cents:number) => (cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  const result = analysis?.result ?? null;
  const nextAction = analysis?.nextAction ?? null;
  // The external model does not receive the reviewed audio. Do not offer its
  // generic reply in place of the available local review of the latest audio.
  const reply = audioReviewPriority ? null : analysis?.reply ?? null;
  const replyPresentation = analysis?.replyPresentation ?? null;
  const postSale = analysis?.postSale ?? null;
  const postSaleReview = analysis?.postSaleReview ?? null;
  const repurchase = !repurchaseDismissed ? analysis?.repurchase ?? null : null;
  const tentativeResult = result?.tentativeCode ? result : null;
  const nextActionReason = nextAction?.aiExplanation || nextAction?.reason || null;
  // D3 — ambiguidade de Próxima Ação: a IA nunca escolhe entre candidatos;
  // exibimos espera de fato adicional e as possibilidades canônicas apenas
  // como leitura, sem botão, escolha ou aplicação.
  const isAmbiguousNextAction = Boolean(nextAction && !nextAction.nextActionCode && nextAction.candidates.length > 1);
  // Uma abstenção explicada pelo Assistente também é informação operacional.
  // Ex.: F2-B bloqueia preço/estoque/frete sem fonte viva e devolve reply=null
  // com um motivo útil. F2-F também preserva hipótese de baixa confiança apenas
  // para leitura, sem permitir que ela dirija ação operacional.
  const hasAnything = Boolean(result?.code || tentativeResult || nextAction || reply?.reply || reply?.reason || postSale || postSaleReview || repurchase);

  return (
    <div className="rounded-md border bg-muted/30 px-3 py-3 text-sm leading-relaxed space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Assistente CRM</span>
        {!analyzing && (analysis || error || invalidated) && (
          <button type="button" onClick={onDismiss} className="text-xs text-muted-foreground hover:text-foreground">
            Ignorar tudo
          </button>
        )}
      </div>

      {invalidated && !analyzing && !analysis && <div role="status" className="rounded border p-2 text-xs">Contexto alterado. Sugestões anteriores indisponíveis. <Button size="sm" variant="outline" onClick={onRetry}>Reanalisar</Button></div>}
      {(documentEvidence||audioEvidence||videoEvidence)&&<div aria-label="Evidências multimodais" className="flex flex-wrap items-center gap-1.5 rounded border bg-background px-2 py-1.5 text-xs"><span className="font-semibold mr-1">Evidências conferidas</span>{documentEvidence&&<span className="rounded bg-muted px-2 py-0.5">Documento</span>}{audioEvidence&&<span className="rounded bg-muted px-2 py-0.5">Áudio</span>}{videoEvidence&&<span className="rounded bg-muted px-2 py-0.5">Vídeo</span>}<span className="ml-auto text-muted-foreground">Somente nesta sessão</span></div>}
      {[{evidence:audioEvidence,dismiss:onDismissAudioEvidence},{evidence:videoEvidence,dismiss:onDismissVideoEvidence}].map(({evidence:audioEvidence,dismiss})=>audioEvidence&&<section key={audioEvidence.messageId} aria-label={audioEvidence.modality==='video'?'Evidência de vídeo':'Evidência de áudio'} className="space-y-2 rounded-md border border-sky-200 bg-background p-2 text-xs dark:border-sky-900">
          <div className="flex items-start justify-between gap-2"><p className="font-semibold">{audioEvidence.modality==='video'?'Evidência de vídeo conferida':'Evidência de áudio conferida'}</p><button type="button" className="underline text-muted-foreground" onClick={dismiss}>{audioEvidence.modality==='video'?'Remover vídeo':'Remover áudio'}</button></div>
          <p className="text-muted-foreground">{audioEvidence.transcript?(audioEvidence.origin==='local_recognition'?'Reconhecimento local conferido':audioEvidence.origin==='local_reviewed'?'Reconhecimento local editado pelo operador':'Transcrição manual do operador'):'Texto de quadro conferido'} · somente nesta sessão.</p>
          {audioEvidence.topics.length>0&&<div className="space-y-1"><p className="font-semibold">Assuntos mencionados — conferir contexto</p>{audioEvidence.topics.map(topic=><div key={topic.label}><p className="font-medium">{topic.label}</p><p className="break-words">{topic.excerpt}</p></div>)}</div>}
          {audioEvidence.modality==='video'&&!!audioEvidence.frames?.length&&<div className="space-y-1 border-t pt-2"><p className="font-semibold">Texto nos quadros conferidos</p>{audioEvidence.frames.map(frame=><div key={frame.seconds}><p className="font-medium">{formatVideoTime(frame.seconds)} · OCR {frame.confidence}/100</p><p className="whitespace-pre-wrap break-words">{frame.text}</p></div>)}</div>}
          <details><summary className="cursor-pointer font-medium">Ver transcrição e fonte</summary>{audioEvidence.transcript&&<><p className="whitespace-pre-wrap break-words">{audioEvidence.transcript}</p>{audioEvidence.modality==='video'&&<p className="text-muted-foreground">Fala da faixa sonora, sem localização por frase.</p>}</>}<p className="text-muted-foreground break-all">Mensagem: {audioEvidence.messageId}</p></details>
          <p className="text-muted-foreground">Consulta local: não confirma acordo, pedido, pagamento ou resolução, não modifica as sugestões canônicas e não envia a transcrição à IA externa.</p>
        </section>)}
      {documentEvidence && (
        <section aria-label="Evidência documental" className="space-y-2 rounded-md border border-sky-200 bg-background p-2 text-xs dark:border-sky-900">
          <div className="flex items-start justify-between gap-2"><div><p className="font-semibold">Evidência documental conferida</p><p>{documentEvidence.kind}</p>{documentEvidence.operatorPurpose&&<p>Finalidade indicada pelo operador: {documentEvidence.operatorPurpose}</p>}</div><button type="button" className="underline text-muted-foreground" onClick={onDismissDocumentEvidence}>Remover</button></div>
          <p className="text-muted-foreground">{documentEvidence.origin==='historical_reference'?'Referência histórica da mensagem · autenticidade não verificada':'Fonte documental privada'} · somente nesta sessão · não é declaração do cliente.</p>
          {!!documentEvidence.quoteRows?.length && <section aria-label="Lista OCR para cotação" className="space-y-1 border-t pt-2"><p className="font-semibold">{documentEvidence.quoteRows.length} linhas reconhecidas para cotação</p><p className="text-muted-foreground">Descrições literais do OCR; confira gramaturas e produtos no original. Sem preço ou associação ao catálogo.</p>{documentEvidence.quoteRows.map(row=><div key={row.line} className="border-t py-1 break-words"><p>{row.description} · {row.unit} · {row.quantity}</p><p className="text-muted-foreground">Página {row.page}, linha {row.line} · OCR</p></div>)}</section>}
          {documentEvidence.referenceOnly && !documentEvidence.quoteRows?.length && <p role="status">Texto reconhecido sem campos estruturados. A referência permite consultar o documento no formulário de venda; nenhum item foi identificado.</p>}
          {documentEvidence.partial && <p role="status">Leitura parcial. Confira o original.</p>}
          {commercialSections.map(section=><section key={section.id} aria-label={section.title} className="space-y-1 border-t pt-2">
            <p className="font-semibold">{section.title}</p>
            {section.id==='unlinked'&&<p className="text-muted-foreground">Campos avulsos: não associam produto, quantidade e preço a uma mesma linha de item. Confira o original.</p>}
            {section.fields.map(group=><div key={group.label} className="break-words">
              <p className="font-medium">{group.label}</p>
              {group.distinctLiteralValues&&<p role="status" className="text-amber-700 dark:text-amber-300">Há valores textuais distintos para este campo. Confira as fontes; nenhum valor foi escolhido.</p>}
              {group.occurrences.map((field,i)=><div key={i} className="pl-2">
                <p>{field.value}</p><p className="text-muted-foreground">Página {field.page}, linha {field.line} · {field.source==='pdf_text'?'Texto PDF':'OCR'}</p>
              </div>)}
            </div>)}
          </section>)}
          {itemSummary && itemSummary.count>0 && <div className="space-y-1 border-t pt-2">
            <p className="font-semibold">{itemSummary.count} itens conferidos{itemSummary.complete?'':' · leitura parcial'}</p>
            {itemSummary.quantities.map(q=><p key={q.unit}>{q.quantity.toLocaleString('pt-BR',{maximumFractionDigits:3})} {q.unit}</p>)}
            <p>Soma dos totais das linhas{itemSummary.complete?'':' reconhecidas'}: {currency(itemSummary.sumCents)}</p>
            {itemSummary.declaredCents!==null&&<p>Total declarado: {currency(itemSummary.declaredCents)}</p>}
            {itemSummary.ambiguousTotal&&<p role="status">Há totais declarados distintos. Confira as fontes.</p>}
            {itemSummary.differenceCents!==null&&itemSummary.differenceCents!==0&&<p role="status" className="font-medium text-amber-700 dark:text-amber-300">Diferença de {currency(Math.abs(itemSummary.differenceCents))} entre total declarado e soma das linhas. Confira o original; descontos, frete ou arredondamento não foram verificados.</p>}
            <details><summary className="cursor-pointer font-medium">Ver produtos e fontes</summary>
              {(documentEvidence.items??[]).map((item,i)=><div key={i} className="border-t py-1 break-words"><p className="font-medium">{item.product}{item.code?' · '+item.code:''}</p><p>{item.quantity} {item.unit??''} · Unitário {item.unitPrice} · Total {item.lineTotal}</p><p className="text-muted-foreground">Página {item.page} · {item.rowKind==='text'?'linhas '+item.row+'–'+item.endLine:'linha geométrica '+item.row} · Texto PDF</p></div>)}
            </details>
          </div>}
          {documentEvidence.itemsPartial&&<p role="status">Itens incompletos ou ambíguos. Não concluir a conferência pelo total parcial.</p>}
          {documentContext&&<div className="space-y-1 border-t pt-2">
            <p className="font-semibold">Contexto comercial consultivo</p>
            <p>Cadastro do contato: {documentContext.role}.</p>
            {documentContext.paymentDiscussion?<div><p>Há menção a pagamento por link ou parcelamento nas mensagens próximas do documento. Não confirma vínculo com este pedido, acordo ou quitação.</p><details><summary className="cursor-pointer text-muted-foreground">Origem da menção</summary><p>{documentContext.paymentDiscussion.sender==='agent'?'Operador':'Contato'} · {new Date(documentContext.paymentDiscussion.createdAt).toLocaleString('pt-BR')}</p><p className="break-all">Mensagem: {documentContext.paymentDiscussion.messageId}</p></details></div>:<p className="text-muted-foreground">{documentContext.anchorAvailable?'Nenhuma menção compatível nas mensagens próximas disponíveis.':'Mensagem original fora do histórico carregado; contexto não correlacionado.'}</p>}
            <p><strong>Orientação:</strong> {documentContext.orientation}</p>
          </div>}
          <details><summary className="cursor-pointer text-muted-foreground">Identificação do documento</summary><p className="break-all">Mensagem: {documentEvidence.messageId}</p></details>
          <p className="text-muted-foreground">Análise local consultiva. Não confirma venda, pagamento ou cadastro, não altera a sugestão canônica da conversa e não envia dados a IA externa.</p>
        </section>
      )}
      {audioReviewPriority&&<p role="status" className="rounded border border-sky-200 bg-background p-2 text-xs">{audioReviewPriority==='pending'?'A última mensagem é um áudio disponível para análise. Use Analisar áudio e Transcrever localmente na conversa antes de preparar uma resposta.':'Áudio conferido. Utilize a orientação local abaixo; a IA externa não recebeu a transcrição.'}</p>}
      {!!reviewedGuidance?.guidance.length&&<section aria-label="Orientação comercial multimodal" className="space-y-2 rounded-md border bg-background p-2 text-xs">
        <div><p className="font-semibold">Orientação comercial a partir dos anexos</p><p className="text-muted-foreground">Regras locais sobre evidências conferidas. Não é uma decisão canônica nem uma análise da IA externa.</p></div>
        {reviewedGuidance.guidance.map(g=><div key={g.category} className="space-y-1 border-t pt-2"><p className="font-medium">{g.title}</p><p>{g.instruction}</p><details><summary className="cursor-pointer text-muted-foreground">Ver trechos e fontes ({g.sources.length})</summary>{g.sources.map((s,i)=><div key={i} className="border-l pl-2 mt-1"><p className="whitespace-pre-wrap break-words">{s.excerpt}</p><p className="text-muted-foreground">{s.modality} · {s.location}</p><p className="text-muted-foreground break-all">Mensagem: {s.messageId}</p></div>)}</details></div>)}
        {reviewedGuidance.draft&&onPrepareReviewedReply&&<div className="space-y-1 border-t pt-2"><p className="font-medium">Rascunho local para revisão</p><p className="whitespace-pre-wrap">{reviewedGuidance.draft}</p><Button type="button" size="sm" variant="outline" disabled={analyzing} onClick={onPrepareReviewedReply}>Preparar rascunho multimodal</Button><p className="text-muted-foreground">Usa o campo de mensagem existente, sem envio automático. Confirme o contexto e adapte a resposta.</p></div>}
      </section>}
      {!analyzing && (analysis || error) && (
        <div className="rounded border border-dashed px-2 py-1 text-xs text-muted-foreground">
          <div className="flex items-center justify-between gap-2">
            <span>Perfil de comunicação · Em construção</span>
            <button type="button" className="underline hover:text-foreground" onClick={() => setShowProfileHelp(value => !value)}>
              O que informar para melhorar a IA?
            </button>
          </div>
          {showProfileHelp && <p className="mt-1 leading-relaxed">Informe como você fala com clientes, apresenta produto e preço, faz follow-up, expressões que usa ou evita e 3 a 5 mensagens reais que representem seu estilo. É opcional e não bloqueia o CRM.</p>}
        </div>
      )}

      {analyzing && (
        <div className="flex items-center gap-2 py-1 text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Analisando o atendimento...
        </div>
      )}

      {!analyzing && error && (
        <div role="status" className="space-y-1.5">
          {errorKind==='credits_exhausted'?<>
            <p className="font-medium">Assistente indisponível — créditos de IA esgotados.</p>
            <p className="text-muted-foreground">O gateway recusou a análise por falta de créditos (HTTP 402). Solicite ao responsável pelo workspace a regularização dos créditos. Você pode continuar o atendimento manualmente.</p>
          </>:<p className="text-muted-foreground">Não foi possível analisar o atendimento agora.</p>}
          <Button size="sm" variant="outline" className="h-7 text-sm" onClick={onRetry}>{errorKind==='credits_exhausted'?'Tentar após regularização':'Tentar de novo'}</Button>
        </div>
      )}

      {!analyzing && !error && analysis && replyPresentation?.continuitySummary && (
        <details className="rounded border bg-background/60 px-2 py-1.5 text-xs text-muted-foreground">
          <summary className="cursor-pointer font-medium">Recuperação contextual</summary>
          <p className="mt-1">{replyPresentation.basis}</p>
          {replyPresentation.continuitySummary.split(' · ').map((item,index)=><p key={index}>{item}</p>)}
        </details>
      )}

      {!analyzing && !error && analysis && !hasAnything && (
        <p className="text-muted-foreground">Ainda não há informação suficiente para sugerir um resultado.</p>
      )}

      {!analyzing && !error && analysis && hasAnything && (
        <div className="space-y-1.5">
          {analysis.localConsultation && <p role="status" className="text-xs font-medium text-muted-foreground">Consulta sem IA · regras e fontes comerciais existentes. Resultado e Próxima Ação não avaliados. Revise antes de usar; envio manual.</p>}
          {result?.code && (
            <div className="space-y-0.5">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">Resultado provável</div>
              <div className="font-medium text-foreground">{result.label}</div>
              {review?.result==='prepared' && <p role="status">Transferido para revisão · não comprova registro.</p>}
              {review?.result==='rejected' && <p role="status">Resultado rejeitado · nenhuma gravação.</p>}
              <div className="text-muted-foreground">Confiança {Math.round(result.confidence * 100)}%</div>
              {result.reason && (
                <p className="text-muted-foreground"><span className="font-medium text-foreground/80">Por quê:</span> {result.reason}</p>
              )}
              {result.evidenceQuotes?.length > 0 && (
                <div className="text-muted-foreground">
                  <span className="font-medium text-foreground/80">Evidência no atendimento:</span>
                  <ul className="mt-0.5 space-y-0.5">
                    {result.evidenceQuotes.slice(0, 3).map((quote, index) => (
                      <li key={`${index}-${quote}`} className="italic">“{quote}”</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {tentativeResult && (
            <div className="rounded border border-amber-200 bg-amber-50/70 px-2 py-1.5 text-amber-950 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-100">
              <div className="font-medium">Hipótese de Resultado: {tentativeResult.tentativeLabel}</div>
              <div className="text-xs text-amber-900/80 dark:text-amber-200/80">
                Confiança {Math.round(tentativeResult.confidence * 100)}% · baixa confiança, não aplicada e sem Próxima Ação derivada.
              </div>
            </div>
          )}

          {nextAction && (
            <div className="space-y-0.5 text-foreground/90">
              <div>
                <span className="text-muted-foreground">Próxima ação sugerida (não registrada): </span>
                {isAmbiguousNextAction
                  ? 'aguardando fato adicional'
                  : nextAction.noImmediateAction
                    ? 'nenhuma ação imediata'
                    : nextAction.nextActionLabel}
                {nextAction.requiresDate && (
                  <span className="ml-1 text-amber-600 dark:text-amber-400">· data necessária</span>
                )}
              </div>
              {isAmbiguousNextAction && (
                <div className="text-muted-foreground">
                  <span className="font-medium text-foreground/80">Possibilidades canônicas:</span>{' '}
                  {nextAction.candidates.map((candidate) => candidate.label).join(' · ')}
                </div>
              )}
              {review?.nextAction==='prepared' && <p role="status">Próxima Ação encaminhada para revisão do Resultado e continuidade; nenhuma gravação por esta preparação.</p>}
              {review?.nextAction==='rejected' && <p role="status">Próxima Ação rejeitada nesta análise · não altera obrigações registradas.</p>}
              {review && nextAction.nextActionCode && review.nextAction==='pending' && (
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Derivada do Resultado provável. Confira o Resultado e a ação canônica no formulário oficial; prazo e responsável não são presumidos.</p>
                  <div className="flex flex-wrap gap-1">
                    {onPrepareNextAction && canPrepareCrmNextActionReview(review,result?.code,nextAction) && <Button type="button" size="sm" variant="outline" onClick={onPrepareNextAction}>Preparar Próxima Ação</Button>}
                    {onRejectSuggestion && <Button type="button" size="sm" variant="ghost" onClick={()=>onRejectSuggestion('nextAction')}>Rejeitar Próxima Ação</Button>}
                  </div>
                </div>
              )}
              {nextActionReason && (
                <p className="text-muted-foreground"><span className="font-medium text-foreground/80">Motivo:</span> {nextActionReason}</p>
              )}
            </div>
          )}

          {reply?.reply && (
            <div className="rounded border border-dashed bg-background/60 px-2 py-1.5">
              <div className="mb-0.5 text-xs uppercase tracking-wide text-muted-foreground">Resposta sugerida</div>
              <p className="whitespace-pre-wrap text-foreground/90">{reply.reply}</p>
              {review?.reply==='prepared' && <p role="status">Texto preparado · não enviado por esta ação.</p>}
              {review?.reply==='rejected' && <p role="status">Resposta rejeitada · nenhum envio.</p>}
              {analysis?.localConsultation && !replyPresentation && reply.reason && (
                <div className="mt-2 border-t border-dashed pt-1.5 text-xs text-muted-foreground">
                  <p className="font-medium">Base consultada · informação interna</p>
                  <p>{reply.reason}</p>
                </div>
              )}
              {replyPresentation && (
                <div className="mt-2 space-y-0.5 border-t border-dashed pt-1.5 text-xs text-muted-foreground">
                  <p><span className="font-medium text-foreground/80">Objetivo sugerido:</span> {replyPresentation.objective}</p>
                  {reply.reason && <p><span className="font-medium text-foreground/80">Motivo:</span> {reply.reason}</p>}
                  <p><span className="font-medium text-foreground/80">Base consultada:</span> {replyPresentation.basis}</p>
                  {replyPresentation.limitation && <p role="status" className="font-medium text-amber-700 dark:text-amber-300">{replyPresentation.limitation}</p>}
                  <p>{analysis?.localConsultation?'Texto baseado na consulta local · revise antes de usar.':'Texto sugerido pela IA · revise antes de usar.'} O envio permanece manual.</p>
                </div>
              )}
            </div>
          )}

          {reply && !reply.reply && reply.reason && (
            <div className="rounded border border-dashed bg-background/60 px-2 py-1.5">
              <div className="mb-0.5 text-xs uppercase tracking-wide text-muted-foreground">Orientação do Assistente</div>
              <p className="whitespace-pre-wrap break-words text-foreground/90">{reply.reason}</p>
            </div>
          )}

          {analysis?.linkedFeedback&&<p className="text-xs text-muted-foreground">Manifestação vinculada ao pedido {analysis.linkedFeedback.number}. Confira o vínculo e confirme o Resultado no fluxo existente.</p>}
          {postSaleReview && (
            <div role="status" className="rounded border border-amber-200 bg-amber-50/70 p-2 text-amber-950 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-100">
              <div className="font-medium">Pós-venda — acompanhamento a conferir</div>
              <p className="mt-0.5">{postSaleReview}</p>
            </div>
          )}
          {postSale && !postSaleReview && (
            <div className="rounded border border-sky-200 bg-sky-50/70 px-2 py-1.5 text-sky-950 dark:border-sky-900 dark:bg-sky-950/20 dark:text-sky-100">
              <div className="font-medium">Pós-venda elegível</div>
              <p className="mt-0.5 text-sky-900/80 dark:text-sky-200/80">{postSale.reason}</p>
              {postSale.deliveryDate && (
                <p className="mt-1 text-xs text-sky-900/75 dark:text-sky-200/75">
                  Data de entrega registrada: {new Date(`${postSale.deliveryDate}T12:00:00`).toLocaleDateString('pt-BR')} · não confirma recebimento pelo cliente. Acompanhamento sugerido, sem ação automática.
                </p>
              )}
              {onPreparePostSale && (
                <div className="mt-1.5">
                  <Button size="sm" variant="outline" className="h-7 border-sky-300 bg-transparent px-2 text-xs hover:bg-sky-100 dark:border-sky-800 dark:hover:bg-sky-900/40" onClick={onPreparePostSale}>
                    Preparar mensagem
                  </Button>
                </div>
              )}
            </div>
          )}

          {repurchase && (
            <div className="rounded border border-amber-200 bg-amber-50/70 px-2 py-1.5 text-amber-950 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-100">
              <div className="font-medium">Oportunidade de recompra</div>
              <p className="mt-0.5 text-amber-900/80 dark:text-amber-200/80">{repurchase.reason}</p>
              {showRepurchaseDetails && (
                <p className="mt-1 text-xs text-amber-900/75 dark:text-amber-200/75">
                  {repurchase.purchaseCount} compras confirmadas
                  {repurchase.lastPurchaseAt ? ` · última compra em ${new Date(repurchase.lastPurchaseAt).toLocaleDateString('pt-BR')}` : ''}
                  {repurchase.likelyProducts.length ? ' · há produtos recorrentes no histórico' : ''}
                </p>
              )}
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <Button size="sm" variant="outline" className="h-7 border-amber-300 bg-transparent px-2 text-xs hover:bg-amber-100 dark:border-amber-800 dark:hover:bg-amber-900/40" onClick={() => setShowRepurchaseDetails(value => !value)}>
                  Analisar
                </Button>
                {onPrepareRepurchase && (
                  <Button size="sm" variant="outline" className="h-7 border-amber-300 bg-transparent px-2 text-xs hover:bg-amber-100 dark:border-amber-800 dark:hover:bg-amber-900/40" onClick={onPrepareRepurchase}>
                    Preparar mensagem
                  </Button>
                )}
                <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setRepurchaseDismissed(true)}>
                  Ignorar
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-1.5 pt-0.5">
            {result?.code && onUseResult && (!review || review.result==='pending') && (
              <><Button size="sm" className="h-7 text-sm" onClick={() => onUseResult(result.code!)}>Usar resultado</Button>{onRejectSuggestion&&<Button size="sm" variant="ghost" onClick={()=>onRejectSuggestion('result')}>Rejeitar Resultado</Button>}</>
            )}
            {reply?.reply && (!review || review.reply==='pending') && (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-7 text-sm"
                  onClick={() => onUseReply(reply.reply!)}
                >
                  Usar resposta
                </Button>{onRejectSuggestion&&<Button size="sm" variant="ghost" onClick={()=>onRejectSuggestion('reply')}>Rejeitar resposta</Button>}
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-sm"
                  onClick={() => { navigator.clipboard?.writeText(reply.reply!); toast.success('Resposta copiada'); }}
                >
                  Copiar
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
