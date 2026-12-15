/**
 * CRM–UX D-01 — segurança das gravações operacionais no cabeçalho.
 * Um UPDATE sem erro pode atingir zero linhas (RLS, registro removido,
 * conversa não criada). Só confirmar sucesso quando o ID efetivamente
 * atualizado retornar da escrita.
 */
export function isConfirmedAttendanceMutation(
  result: { id: string } | null | undefined,
  expectedConversationId: string | null | undefined,
): boolean {
  return Boolean(expectedConversationId && result?.id === expectedConversationId);
}

/** Trava síncrona: previne dois cliques antes do primeiro setState renderizar. */
export interface AttendanceWriteGate {
  acquire(): boolean;
  release(): void;
  locked(): boolean;
}
export function createAttendanceWriteGate(): AttendanceWriteGate {
  let active = false;
  return {
    acquire() {
      if (active) return false;
      active = true;
      return true;
    },
    release() { active = false; },
    locked() { return active; },
  };
}

/** R06 — leitura de contraprova; nenhum escritor nem nova decisão comercial. */
export interface CrmWriteReceipt {
  contactId: string;
  conversationId: string;
  kind: 'result' | 'snooze';
  label: string;
  dueAt: string | null;
  actionTitle: string | null;
  resultCode?: string;
  recordedAt?: string;
  status: 'writing' | 'reading' | 'confirmed' | 'uncertain';
  elapsedMs?: number;
  /** RR05: client clock, not a server timestamp or persisted audit record. */
  startedAtMs?: number;
  startedAt?: string;
  confirmedAt?: string;
  contactLabel?: string;
  sessionScope?: string;
}
export interface CrmWriteSnapshot {
  id: string;
  conversation_id: string;
  last_result_code: string | null;
  last_result_at: string | null;
  official_task_present: boolean;
  next_action_title: string | null;
  next_action_text: string | null;
  next_action_date: string | null;
  return_at: string | null;
  attendance_state: string | null;
}
function sameInstant(left?: string | null, right?: string | null): boolean {
  return Boolean(left && right && Number.isFinite(Date.parse(left)) && Date.parse(left) === Date.parse(right));
}
/** Só confirma uma leitura posterior ao retorno positivo do escritor. */
export function confirmCrmWriteReadback(receipt: CrmWriteReceipt, snapshot?: CrmWriteSnapshot | null): boolean {
  if (receipt.status !== 'reading' || !snapshot || snapshot.id !== receipt.contactId || snapshot.conversation_id !== receipt.conversationId) return false;
  if (receipt.kind === 'snooze') {
    return snapshot.official_task_present && Boolean(snapshot.next_action_title?.trim())
      && sameInstant(snapshot.next_action_date, receipt.dueAt) && sameInstant(snapshot.return_at, receipt.dueAt)
      && snapshot.attendance_state === 'retornar_em';
  }
  if (snapshot.last_result_code !== receipt.resultCode || !sameInstant(snapshot.last_result_at, receipt.recordedAt)) return false;
  if (receipt.dueAt) {
    return snapshot.official_task_present && snapshot.next_action_title === receipt.actionTitle
      && sameInstant(snapshot.next_action_date, receipt.dueAt);
  }
  return !snapshot.official_task_present && !snapshot.next_action_date
    && (snapshot.next_action_text?.trim() || null) === receipt.actionTitle;
}
export interface CrmTaskReadbackExpectation {
  contactId: string;
  source: string;
  title: string;
  day: string;
  time: string;
  assignedTo?: string | null;
  taskId?: string;
}
export function hasConfirmedCrmTask(expectation: CrmTaskReadbackExpectation, rows: readonly {
  id?:string; contact_id: string | null; source: string | null; title: string; status: string;
  scheduled_date: string | null; scheduled_time: string | null; assigned_to?: string | null;
}[] | null): boolean {
  if (!rows) return false;
  const active = rows.filter(row => row.contact_id === expectation.contactId
    && row.source === expectation.source && ['pendente','andamento'].includes(row.status));
  return active.length === 1 && active[0].title === expectation.title
    && active[0].scheduled_date === expectation.day && active[0].scheduled_time?.slice(0,5) === expectation.time
    && (expectation.assignedTo === undefined || active[0].assigned_to === expectation.assignedTo)
    && (expectation.taskId===undefined||active[0].id===expectation.taskId);
}

/** RR01: recorded status, not a claim of actual task execution. */
export function classifyCrmTaskDisplayStatus(status: string | null | undefined): 'active' | 'historical' | 'review' {
  const value = String(status ?? '').normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase();
  if (value === 'pendente' || value === 'andamento') return 'active';
  if (value === 'concluido' || value === 'concluida') return 'historical';
  return 'review';
}

/** RR05: preserve original monotonic start across read retries and confirm once. */
export function finalizeCrmWriteReceipt(
  receipt: CrmWriteReceipt,
  snapshot: CrmWriteSnapshot | null | undefined,
  nowMs: number,
  confirmedAt: string,
): CrmWriteReceipt | null {
  if (!confirmCrmWriteReadback(receipt, snapshot)) return null;
  const start = receipt.startedAtMs;
  const elapsedMs = typeof start === 'number' && Number.isFinite(start)
    && Number.isFinite(nowMs) && nowMs >= start ? Math.round(nowMs - start) : undefined;
  return {
    ...receipt,
    status: 'confirmed',
    actionTitle: receipt.kind === 'snooze' ? snapshot?.next_action_title ?? null : receipt.actionTitle,
    elapsedMs,
    confirmedAt: Number.isFinite(Date.parse(confirmedAt)) ? confirmedAt : undefined,
  };
}
/** The visible journal is only the latest local receipt per context and identity. */
export function listCrmSessionReceipts(
  receipts: Readonly<Record<string, CrmWriteReceipt>>,
  scope: string | null,
): Array<[string, CrmWriteReceipt]> {
  if (!scope) return [];
  return Object.entries(receipts)
    .filter(([key, receipt]) => receipt.sessionScope === scope && key === `${receipt.contactId}|${receipt.conversationId ?? ''}`)
    .sort(([, a], [, b]) => (b.startedAtMs ?? -1) - (a.startedAtMs ?? -1));
}

/** CLEAN-07: confirm the actual persisted state of the selected conversation. */
export function isConfirmedAttendanceConclusion(
  row: {id: string; contact_id: string | null; status: string | null; attendance_state: string | null;
    needs_reply: boolean | null; unread_count: number | null; resolved_at: string | null} | null | undefined,
  contactId: string, conversationId: string, resolvedAt: string,
): boolean {
  return Boolean(contactId && conversationId && row?.id === conversationId && row.contact_id === contactId
    && row.status === 'resolved' && row.attendance_state === 'concluido' && row.needs_reply === false
    && row.unread_count === 0 && Number.isFinite(Date.parse(resolvedAt))
    && Date.parse(row.resolved_at ?? '') === Date.parse(resolvedAt));
}
