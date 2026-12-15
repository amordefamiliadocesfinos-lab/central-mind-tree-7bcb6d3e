import { format, isValid, parseISO } from 'date-fns';

/** Origem da escolha, não autoria ou validação do fato comercial. */
export type CrmResultSelectionOrigin = 'manual' | 'assistant_prefill_confirmed';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Só Retorno combinado permite uma data neste formulário.
 * Ao trocar de Resultado, nunca reutilizar uma data selecionada anteriormente.
 */
export function getCrmResultScheduledFor(resultCode: string, date: string, time: string): string | null {
  if (resultCode !== 'CRM-RES-022' || !DATE_ONLY.test(date)) return null;
  return /^\d{2}:\d{2}$/.test(time) ? `${date}T${time}` : date;
}

/** Data sem horário é compromisso do dia, não agendamento explícito à meia-noite. */
export function formatCrmResultNextActionDate(
  nextActionDate: string | null | undefined,
  scheduledFor?: string | null,
): string {
  if (!nextActionDate) return '';
  if (scheduledFor && DATE_ONLY.test(scheduledFor)) {
    return ` em ${scheduledFor.slice(8, 10)}/${scheduledFor.slice(5, 7)} (ao longo do dia)`;
  }
  const date = parseISO(nextActionDate);
  return isValid(date) ? ` em ${format(date, 'dd/MM HH:mm')}` : '';
}

import { CRM_CANONICAL_RESULTS } from './canonical/results';
import type { CrmResultCode } from './canonical/types';
import { filterCrmResults } from './resultSearch';

/** RR04: a busca muda a apresentação, nunca apaga uma escolha válida. */
export function filterCrmResultsKeepingSelection<T extends { code: string; label: string; description: string }>(
  results: readonly T[], search: string, selectedCode: string,
): T[] {
  const matches = new Set(filterCrmResults(results, search).map(result => result.code));
  return results.filter(result => matches.has(result.code) || result.code === selectedCode);
}
export function isCanonicalCrmResultCode(value: string): value is CrmResultCode {
  return CRM_CANONICAL_RESULTS.some(result => result.code === value);
}
export interface CrmAttendanceOpenRequest {
  mode: 'outcome' | 'snooze';
  id: number;
  contextKey: string;
  presetResultCode?: string;
  suggestionReview?: {isCurrent:()=>boolean;onAccepted:()=>void};
}
/** Consume only a request for this context and an idle form. Never reset a draft. */
export function resolveCrmAttendanceOpenRequest(input: {
  request: CrmAttendanceOpenRequest;
  contextKey: string;
  activeMode: 'outcome' | 'snooze' | null;
  blocked: boolean;
}): { mode: 'outcome' | 'snooze'; resultCode: CrmResultCode | ''; selectionOrigin: CrmResultSelectionOrigin } | null {
  const { request, contextKey, activeMode, blocked } = input;
  if (request.contextKey !== contextKey || activeMode || blocked || (request.suggestionReview && !request.suggestionReview.isCurrent())) return null;
  if (request.presetResultCode !== undefined) {
    if (request.mode !== 'outcome' || !isCanonicalCrmResultCode(request.presetResultCode)) return null;
    return { mode: 'outcome', resultCode: request.presetResultCode, selectionOrigin: 'assistant_prefill_confirmed' };
  }
  return { mode: request.mode, resultCode: '', selectionOrigin: 'manual' };
}
