import { format } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { refreshCrmLiveContext } from './liveContext';
import { crmAssignmentPatch } from './continuityReview';
import { normalizeCrmStage } from './model';
import { classifyTemporalFact, evaluateTemporalAuthority } from './temporalAuthority';

const CRM_ROOT_NODE_ID = 'd7c76db8-b7e0-4ce1-87ca-21275c346326';
export const CRM_TASK_SOURCE = 'crm_next_action';

export interface CrmNextAction {
  title: string | null | undefined;
  dueAt: string | null | undefined;
  /** Omitted preserves existing assignment. Null explicitly clears it. */
  assignedTo?: string | null;
  /** Review must update the same active task, never create a replacement. */
  expectedTaskId?: string | null;
}

export interface SetCrmNextActionInput {
  contactId: string;
  title: string;
  dueAt: string;
  assignedTo?: string | null;
  /** Review must update the same active task, never create a replacement. */
  expectedTaskId?: string | null;
  /** Use somente quando a ação é um retorno operacional desta conversa. */
  conversationId?: string | null;
  syncConversationReturn?: boolean;
  /** Materialização de intenção já registrada, sem substituir tarefa concorrente. */
  expectedContactTitle?: string;
  expectedContactStage?: string|null;
}

async function syncMatchingConversationReturn(input: {
  contactId: string;
  previousDueAt?: string | null;
  nextDueAt: string | null;
  conversationId?: string | null;
}) {
  const payload = input.nextDueAt
    ? { return_at: input.nextDueAt }
    : { return_at: null, attendance_state: 'aguardando_cliente' };

  if (input.conversationId) {
    const { error } = await supabase.from('service_conversations')
      .update(payload)
      .eq('id', input.conversationId)
      .eq('contact_id', input.contactId);
    if (error) throw error;
    return;
  }

  // A página de tarefas conhece o contato, mas não necessariamente a conversa.
  // Só sincronizamos retornos que representam exatamente a ação canônica anterior.
  if (!input.previousDueAt) return;
  const { error } = await supabase.from('service_conversations')
    .update(payload)
    .eq('contact_id', input.contactId)
    .eq('return_at', input.previousDueAt)
    .in('attendance_state', ['retornar_em', 'aguardando_cliente']);
  if (error) throw error;
}

function formatHistoryDate(value?: string | null) {
  if (!value) return 'Sem data';
  const date = value.slice(0, 10);
  const [year, month, day] = date.split('-');
  return year && month && day ? `${day}/${month}/${year}` : value;
}

export function describeCrmNextActionChange(input: {
  previousTitle?: string | null;
  previousDueAt?: string | null;
  nextTitle: string;
  nextDueAt: string;
}) {
  const previousTitle = input.previousTitle?.trim() || null;
  const sameTitle = previousTitle === input.nextTitle.trim();
  if (sameTitle && input.previousDueAt && input.previousDueAt !== input.nextDueAt) {
    return `Próxima ação reagendada: ${input.nextTitle} · ${formatHistoryDate(input.previousDueAt)} → ${formatHistoryDate(input.nextDueAt)}`;
  }
  return `Próxima ação substituída: ${previousTitle || 'Sem título'} → ${input.nextTitle}`;
}

function requireValidAction(action: CrmNextAction) {
  const title = action.title?.trim();
  if (!title || !action.dueAt) throw new Error('Próxima ação e data são obrigatórias');
  const due = new Date(action.dueAt);
  if (Number.isNaN(due.getTime())) throw new Error('Data inválida para a próxima ação do CRM');
  return { title, dueAt: action.dueAt, due };
}

/** Mantém no máximo uma tarefa oficial pendente por contato. */
export async function syncCrmNextActionTask(contactId: string, action: CrmNextAction) {
  const { data: pending, error: findError } = await supabase
    .from('tasks')
    .select('id,status')
    .eq('contact_id', contactId)
    .eq('source', CRM_TASK_SOURCE)
    .is('deleted_at', null)
    .in('status', ['pendente', 'andamento'])
    .order('created_at', { ascending: true });
  if (findError) throw findError;

  const [existing, ...duplicates] = pending || [];
  // Duplicidade não constitui trabalho executado. Não marcar tarefa como
  // concluída automaticamente; o banco impede novas duplicações ativas.
  if (duplicates.length > 0) {
    throw new Error('Mais de uma Próxima Ação oficial ativa para o contato. Reconciliação supervisionada necessária.');
  }

  if(action.expectedTaskId===null&&existing)throw new Error('Já existe obrigação ativa. Revise o contexto.');
  if(action.expectedTaskId&&existing?.id!==action.expectedTaskId)throw new Error('Obrigação revisada não está mais ativa. Confira o contexto.');

  if (!action.title || !action.dueAt) {
    if (existing?.id) {
      const { error } = await supabase.from('tasks')
        .update({ status: 'concluído', updated_at: new Date().toISOString() })
        .eq('id', existing.id);
      if (error) throw error;
    }
    return;
  }

  const { title, dueAt, due } = requireValidAction(action);
  const payload = {
    title,
    contact_id: contactId,
    node_id: CRM_ROOT_NODE_ID,
    source: CRM_TASK_SOURCE,
    status: action.expectedTaskId && existing ? existing.status : 'pendente',
    scheduled_date: format(due, 'yyyy-MM-dd'),
    due_date: format(due, 'yyyy-MM-dd'),
    scheduled_time: format(due, 'HH:mm'),
    ...crmAssignmentPatch(action.assignedTo),
    updated_at: new Date().toISOString(),
  };

  if (existing?.id) {
    if(action.expectedTaskId){
      const {data,error}=await supabase.from('tasks').update(payload).eq('id',existing.id).eq('contact_id',contactId).eq('source',CRM_TASK_SOURCE).eq('status',existing.status).is('deleted_at',null).select('id').maybeSingle();
      if(error)throw error;
      if(data?.id!==existing.id)throw new Error('Obrigação alterada durante a gravação. Efeito a conferir.');
      return;
    }
    const { error } = await supabase.from('tasks').update(payload).eq('id', existing.id);
    if (error) throw error;
    return;
  }

  const { error } = await supabase.from('tasks').insert(payload);
  if (!error) return;
  if (error.code !== '23505' || action.expectedTaskId===null) throw error;

  // Outra requisição criou a tarefa após nossa leitura. O índice parcial
  // garante uma única linha ativa; reutilizá-la é seguro e não perde histórico.
  const { data: concurrent, error: readError } = await supabase.from('tasks')
    .select('id')
    .eq('contact_id', contactId)
    .eq('source', CRM_TASK_SOURCE)
    .is('deleted_at', null)
    .in('status', ['pendente', 'andamento'])
    .maybeSingle();
  if (readError) throw readError;
  if (!concurrent) throw error;
  const { error: updateError } = await supabase.from('tasks')
    .update(payload).eq('id', concurrent.id);
  if (updateError) throw updateError;
}

/** Define a intenção comercial canônica e sua representação executável. */
export async function setCrmNextAction(input: SetCrmNextActionInput) {
  const { title, dueAt } = requireValidAction(input);
  const { data: currentContact, error: currentContactError } = await supabase.from('contacts')
    .select('next_action_text, next_action_date, next_contact_date, commercial_opt_out, funnel_status')
    .eq('id', input.contactId)
    .maybeSingle();
  if (currentContactError) throw currentContactError;
  if(input.expectedTaskId===null){
    if(!currentContact||currentContact.commercial_opt_out||(input.expectedContactStage!==undefined&&normalizeCrmStage(currentContact.funnel_status)!==normalizeCrmStage(input.expectedContactStage))||!input.expectedContactTitle||currentContact.next_action_text!==input.expectedContactTitle||title!==input.expectedContactTitle||currentContact.next_action_date||currentContact.next_contact_date||Date.parse(dueAt)<=Date.now())throw new Error('Intenção de retomada não está mais válida. Revise o contexto.');
    const {data:active,error}=await supabase.from('tasks').select('id').eq('contact_id',input.contactId).eq('source',CRM_TASK_SOURCE).is('deleted_at',null).in('status',['pendente','andamento']);
    if(error)throw error;
    if(active?.length)throw new Error('Já existe obrigação ativa. Revise o contexto.');
  }
  const previousDueAt = currentContact?.next_action_date ?? currentContact?.next_contact_date ?? null;
  const previousTitle = currentContact?.next_action_text ?? null;
  const isReschedule = Boolean(previousDueAt && (previousDueAt !== dueAt || previousTitle !== title));
  const temporalDecision = isReschedule
    ? evaluateTemporalAuthority(
        classifyTemporalFact({ eventCode: 'next_action_rescheduled' }),
        { kind: 'next_action', dependency: 'conversation_context', scheduledAt: previousDueAt },
      )
    : null;
  const contactUpdate = supabase.from('contacts').update({
    next_action_text: title,
    next_action_date: dueAt,
    // Compatibilidade temporária com os filtros e cartões legados.
    next_contact_date: dueAt,
    updated_at: new Date().toISOString(),
  }).eq('id', input.contactId);
  if(input.expectedTaskId===null){
    const {data,error}=await contactUpdate.eq('next_action_text',input.expectedContactTitle!).eq('commercial_opt_out',false).is('next_action_date',null).is('next_contact_date',null).select('id').maybeSingle();
    if(error)throw error;
    if(data?.id!==input.contactId)throw new Error('Intenção registrada alterada durante a confirmação. Efeito a conferir.');
  }else{const {error}=await contactUpdate;if(error)throw error;}

  await syncCrmNextActionTask(input.contactId, { title, dueAt, assignedTo: input.assignedTo, expectedTaskId:input.expectedTaskId });

  // A substituição já é segura pela tarefa única; o histórico torna o
  // reagendamento explicável sem criar uma segunda obrigação pendente.
  if (isReschedule) {
    const { error: historyError } = await supabase.from('contact_history').insert({
      contact_id: input.contactId,
      event_type: 'follow_up',
      interaction_type: 'sistema',
      description: describeCrmNextActionChange({
        previousTitle,
        previousDueAt,
        nextTitle: title,
        nextDueAt: dueAt,
      }),
      interaction_date: new Date().toISOString(),
      event_metadata: {
        source: CRM_TASK_SOURCE,
        previous_title: previousTitle,
        previous_due_at: previousDueAt,
        next_title: title,
        next_due_at: dueAt,
        temporal_fact: 'next_action_rescheduled',
        temporal_decision: temporalDecision?.decision ?? null,
      },
    });
    if (historyError) throw historyError;
  }

  if (input.syncConversationReturn || previousDueAt) {
    await syncMatchingConversationReturn({
      contactId: input.contactId,
      previousDueAt,
      nextDueAt: dueAt,
      conversationId: input.syncConversationReturn ? input.conversationId : null,
    });
  }
  refreshCrmLiveContext({
    contactId: input.contactId,
    type: 'next_action',
    occurredAt: new Date().toISOString(),
    summary: `Próxima ação atualizada: ${title}.`,
  });
}

/** Limpa apenas a próxima ação oficial; histórico e tarefas manuais permanecem. */
export async function clearCrmNextAction(contactId: string, conversationId?: string | null) {
  const { data: currentContact, error: currentContactError } = await supabase.from('contacts')
    .select('next_action_date, next_contact_date')
    .eq('id', contactId)
    .maybeSingle();
  if (currentContactError) throw currentContactError;
  const previousDueAt = currentContact?.next_action_date ?? currentContact?.next_contact_date ?? null;
  const { error: contactError } = await supabase.from('contacts').update({
    next_action_text: null,
    next_action_date: null,
    next_contact_date: null,
    updated_at: new Date().toISOString(),
  }).eq('id', contactId);
  if (contactError) throw contactError;
  await syncCrmNextActionTask(contactId, { title: null, dueAt: null });
  await syncMatchingConversationReturn({
    contactId,
    previousDueAt,
    nextDueAt: null,
    conversationId,
  });
  refreshCrmLiveContext({
    contactId,
    type: 'next_action',
    occurredAt: new Date().toISOString(),
    summary: 'Próxima ação oficial encerrada.',
  });
}

/** A conclusão da tarefa oficial encerra também a intenção que ela representa. */
export async function completeCrmNextAction(contactId: string) {
  await clearCrmNextAction(contactId);
}
