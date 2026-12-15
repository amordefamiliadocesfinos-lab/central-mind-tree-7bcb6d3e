/**
 * CRM B2 — justificativa e proveniência compacta da resposta sugerida.
 * Somente apresentação. Não cria Resultado, mensagem, pedido ou tarefa.
 * O sinal de áudio é limitado à janela de mensagens recebida pelo Assistente.
 */
import type { CrmAiContext } from './aiContext';
import type { CrmReplySuggestion } from './aiReplySuggestion';

export interface CrmAssistantReplyPresentation {
  objective: string;
  basis: string;
  limitation: string | null;
  continuitySummary?: string;
}

export function summarizeCrmAssistantReply(
  context: Pick<CrmAiContext, 'messages' | 'liveContext' | 'continuity' | 'continuityRead'>,
  reply: Pick<CrmReplySuggestion, 'intent'> | null,
): CrmAssistantReplyPresentation {
  const objective: Record<string, string> = {
    answer: 'Responder à solicitação do interlocutor',
    follow_up: 'Dar continuidade ao atendimento',
    clarify: 'Solicitar esclarecimento antes de avançar',
    acknowledge: 'Confirmar recebimento ou entendimento',
    none: 'Não há resposta indicada neste momento',
  };
  const intent = String(reply?.intent ?? 'none');
  const messages = context.messages ?? [];
  const withUntranscribedAudio = messages.some(message =>
    (message as typeof message & { contentAvailability?: string }).contentAvailability === 'audio_untranscribed'
    || /^\[Áudio não transcrito:/i.test(String(message.content ?? '').trim()));
  const read=context.continuityRead;
  const references=context.continuity?.length ?? 0;
  const status=read?.status==='ok'?'Concluída':read?.status==='partial'?'Parcial — falha em parte da leitura':read?.status==='failed'?'Falha na recuperação': 'Não aferida';
  const stage=read?.failureStage==='conversations'?'consulta de conversas':read?.failureStage==='messages'?'consulta de mensagens':read?.failureStage==='identity'?'identidade indisponível':read?.failureStage==='unknown'?'consulta complementar':'';
  const continuitySummary=[
    `Recuperação complementar: ${status}${stage?' ('+stage+')':''}`,
    `Conversas candidatas: ${read?.candidates ?? 'não aferido'}`,
    `Conversas complementares verificadas: ${read?.verified ?? 'não aferido'}`,
    `Textos lidos: ${read?.textsRead ?? 'não aferido'}`,
    `Textos elegíveis antes da seleção: ${read?.eligible ?? 'não aferido'}`,
    `Referências selecionadas: ${references}`,
    `Referências preparadas para requisição: ${Math.min(references,12)}`,
    `Contexto Vivo: ${context.liveContext?'disponível':'indisponível'}`,
    ...(read?.failedReads?[`Leituras com falha: ${read.failedReads}`]:[]),
    'Preparação local não comprova envio ou aproveitamento pelo modelo.',
  ].join(' · ');
  const basis = messages.length > 0
    ? `Janela recente: ${messages.length} mensagem(ns) consultada(s)${context.liveContext ? ', com memória interpretativa disponível' : ''}${context.continuity?.length ? `; ${context.continuity.length} referência(s) histórica(s) complementar(es)` : ''}. Não equivale ao histórico completo.`
    : 'Sem mensagens recentes no contexto consultado. A sugestão não substitui a verificação do histórico.';
  return {
    objective: objective[intent] ?? 'Ação sugerida para avaliação do operador',
    basis,
    continuitySummary,
    limitation: withUntranscribedAudio
      ? 'Há áudio não transcrito nesta janela. Confira a mensagem antes de concluir entrega, acordo ou resolução.'
      : null,
  };
}
