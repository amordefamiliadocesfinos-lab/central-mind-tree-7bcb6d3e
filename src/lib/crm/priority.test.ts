import { getCrmPriority, getCrmOutOfQueueReview, type CrmPriorityInput } from './priority';
import { getOfficialCrmTaskDueAt } from './officialTask';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`CRM priority: ${message}`);
}

const now = new Date('2026-08-27T20:08:00.000Z');
const waitingBase: CrmPriorityInput = {
  status: 'open',
  attendance_state: 'aguardando_resposta',
  attendance_state_updated_at: '2026-08-27T20:00:00.000Z',
  last_outbound_at: '2026-08-27T19:59:00.000Z',
  last_message_at: '2026-08-27T19:59:00.000Z',
  last_inbound_at: '2026-08-27T19:50:00.000Z',
  needs_reply: true,
  no_response_status: 'follow_up_urgente',
  // Resultado canônico já registrado depois da última entrada do cliente.
  last_result_at: '2026-08-27T19:58:00.000Z',
};

const res003 = getCrmPriority(waitingBase, now);
assert(res003.level === 'P4' && res003.reason === 'waiting_customer' && !res003.operational,
  'RES-003 aguardando resposta, sem próxima ação e sem nova mensagem deve sair da Prioridade.');

const replied = getCrmPriority({
  ...waitingBase,
  attendance_state_updated_at: '2026-08-27T20:05:00.000Z',
  last_inbound_at: '2026-08-27T20:05:00.000Z',
  last_message_at: '2026-08-27T20:05:00.000Z',
}, now);
assert(replied.operational && replied.reason === 'needs_reply',
  'nova mensagem do cliente deve voltar à atenção.');

const overdueReturn = getCrmPriority({
  ...waitingBase,
  needs_reply: false,
  return_at: '2026-08-27T20:05:00.000Z',
}, now);
assert(overdueReturn.operational,
  'return_at vencido e posterior ao início da espera deve voltar à atenção.');

const overdueAction = getCrmPriority({
  ...waitingBase,
  needs_reply: false,
  next_action_date: '2026-08-27T20:05:00.000Z',
}, now);
assert(overdueAction.operational,
  'próxima ação vencida e posterior ao início da espera deve voltar à atenção.');

const residualAction = getCrmPriority({
  ...waitingBase,
  next_contact_date: '2026-08-27T12:00:00.000Z',
}, now);
assert(residualAction.level === 'P4' && !residualAction.operational,
  'data legada residual anterior ao início da espera não pode reativar a Prioridade.');

const canonicalPendingTaskWhileWaiting = getCrmPriority({
  ...waitingBase,
  needs_reply: false,
  // Resultado posterior ao último outbound: a ação segue pendente em vez de
  // cair em "Registrar resultado" por execução ainda sem classificação.
  last_result_at: '2026-08-27T20:01:00.000Z',
  next_action_date: '2026-08-27T12:00:00.000Z',
}, now);
assert(canonicalPendingTaskWhileWaiting.operational && canonicalPendingTaskWhileWaiting.reason === 'next_action_today',
  'Próxima Ação canônica pendente não pode ser ocultada só porque houve estado de espera posterior.');

const pendingResult = getCrmPriority({ ...waitingBase, needs_reply: false, last_result_at: null }, now);
assert(pendingResult.operational && pendingResult.reason === 'pending_result',
  'resposta do cliente ainda sem Resultado registrado deve permanecer acessível após o envio.');

const noInboundPending = getCrmPriority({ ...waitingBase, needs_reply: false, last_inbound_at: null, last_result_at: null }, now);
assert(!noInboundPending.operational,
  'envio sem nenhuma resposta pendente continua saindo da Prioridade.');

const executedDueAction = getCrmPriority({
  status: 'open',
  attendance_state: 'aguardando_cliente',
  needs_reply: false,
  next_action_date: '2026-08-27T18:00:00.000Z',
  last_outbound_at: '2026-08-27T19:00:00.000Z',
  last_message_at: '2026-08-27T19:00:00.000Z',
  last_result_at: '2026-08-26T12:00:00.000Z',
}, now);
assert(executedDueAction.operational && executedDueAction.reason === 'pending_result',
  'ação oficial já executada por outbound após o vencimento deve virar Registrar resultado, sem concluir a tarefa.');

const resultAfterExecutedAction = getCrmPriority({
  status: 'open',
  attendance_state: 'aguardando_cliente',
  needs_reply: false,
  next_action_date: '2026-08-27T18:00:00.000Z',
  last_outbound_at: '2026-08-27T19:00:00.000Z',
  last_message_at: '2026-08-27T19:00:00.000Z',
  last_result_at: '2026-08-27T19:05:00.000Z',
}, now);
assert(resultAfterExecutedAction.operational && resultAfterExecutedAction.reason === 'next_action_today',
  'se já houve Resultado depois do outbound, a tarefa ainda pendente continua explícita até o writer concluí-la/substituí-la.');

const futureReactivation = getCrmPriority({ status: 'resolved', reactivation_at: '2026-09-15T09:00:00.000Z' }, now);
assert(!futureReactivation.operational,
  'reativação futura não pode colocar cliente encerrado na Prioridade agora.');

const dueReactivation = getCrmPriority({ status: 'resolved', reactivation_at: '2026-08-27T09:00:00.000Z' }, now);
assert(dueReactivation.operational && dueReactivation.reason === 'reactivation_today',
  'reativação vencida hoje deve trazer o cliente encerrado de volta à atenção.');

const duePostSale = getCrmPriority({ status: 'resolved', next_action_date: '2026-08-27T09:00:00.000Z' }, now);
assert(duePostSale.operational && duePostSale.reason === 'next_action_today',
  'pós-venda agendado deve retornar à atenção na data programada.');

const dateOnlyReturn = getCrmPriority({
  attendance_state: 'aguardando_cliente',
  // Data sem horário é persistida no início do dia local (America/Sao_Paulo).
  return_at: '2026-08-27T03:00:00.000Z',
}, now);
assert(dateOnlyReturn.operational && dateOnlyReturn.reason === 'return_today',
  'retorno para hoje sem horário deve ficar acionável durante o próprio dia.');

const futureReturn = getCrmPriority({ attendance_state: 'aguardando_cliente', next_action_date: '2026-08-27T21:00:00.000Z' }, now);
assert(!futureReturn.operational,
  'retorno com horário explícito futuro deve permanecer fora da fila até o horário chegar.');

const futureOfficialAction = getCrmPriority({
  status: 'open',
  attendance_state: 'retornar_em',
  next_action_date: '2026-09-01T12:00:00.000Z',
}, now);
assert(!futureOfficialAction.operational && futureOfficialAction.reason === 'waiting_customer',
  'tarefa oficial futura sem outro fato atual deve ficar fora da Prioridade.');

const dueFromPostgresTime = getOfficialCrmTaskDueAt('2026-08-24', '09:00:00');
assert(dueFromPostgresTime !== null,
  'horário PostgreSQL com segundos deve formar uma obrigação CRM válida.');
const overdueOfficialTask = getCrmPriority({
  status: 'resolved',
  next_action_date: dueFromPostgresTime,
}, now);
assert(overdueOfficialTask.operational && overdueOfficialTask.reason === 'next_action_overdue',
  'tarefa oficial vencida há dias deve permanecer acionável na Inbox.');

const futureFromShortTime = getOfficialCrmTaskDueAt('2026-09-01', '09:00');
assert(futureFromShortTime !== null,
  'horário sem segundos deve continuar sendo aceito.');
const futureTask = getCrmPriority({
  status: 'resolved',
  next_action_date: futureFromShortTime,
}, now);
assert(!futureTask.operational && futureTask.reason === 'resolved',
  'tarefa oficial futura não deve antecipar a atenção.');

const futureActionWithInbound = getCrmPriority({
  status: 'open',
  attendance_state: 'retornar_em',
  next_action_date: '2026-09-01T12:00:00.000Z',
  needs_reply: true,
  last_outbound_at: '2026-08-27T19:59:00.000Z',
  attendance_state_updated_at: '2026-08-27T20:00:00.000Z',
  last_inbound_at: '2026-08-27T20:05:00.000Z',
  last_message_at: '2026-08-27T20:05:00.000Z',
}, now);
assert(futureActionWithInbound.operational && futureActionWithInbound.reason === 'needs_reply',
  'nova mensagem deve continuar tendo precedência sobre uma tarefa futura.');

const futureActionWithOverdueReturn = getCrmPriority({
  status: 'open',
  attendance_state: 'retornar_em',
  next_action_date: '2026-09-01T12:00:00.000Z',
  return_at: '2026-08-27T19:00:00.000Z',
}, now);
assert(futureActionWithOverdueReturn.operational && futureActionWithOverdueReturn.reason === 'return_today',
  'retorno vencido deve manter precedência sobre uma tarefa futura.');


const noNewFactAcknowledged = getCrmPriority({
  ...waitingBase,
  needs_reply: false,
  last_inbound_at: '2026-08-27T19:58:00.000Z',
  last_outbound_at: '2026-08-27T20:00:00.000Z',
  last_message_at: '2026-08-27T20:00:00.000Z',
  last_result_at: '2026-08-27T19:40:00.000Z',
  last_no_new_fact_at: '2026-08-27T20:02:00.000Z',
}, now);
assert(!noNewFactAcknowledged.operational && noNewFactAcknowledged.reason === 'waiting_customer',
  'revisão humana sem fato novo retira da fila após resposta, sem criar Resultado');

const newInboundAfterReview = getCrmPriority({
  ...waitingBase,
  needs_reply: true,
  last_inbound_at: '2026-08-27T20:06:00.000Z',
  last_outbound_at: '2026-08-27T20:00:00.000Z',
  last_message_at: '2026-08-27T20:06:00.000Z',
  attendance_state_updated_at: '2026-08-27T20:06:00.000Z',
  last_result_at: '2026-08-27T19:40:00.000Z',
  last_no_new_fact_at: '2026-08-27T20:02:00.000Z',
}, now);
assert(newInboundAfterReview.operational,
  'uma nova mensagem recebida depois da revisão deve reativar a fila');

const existingTaskStillDue = getCrmPriority({
  ...waitingBase,
  needs_reply: false,
  next_action_date: '2026-08-27T18:00:00.000Z',
  last_inbound_at: '2026-08-27T19:58:00.000Z',
  last_outbound_at: '2026-08-27T20:00:00.000Z',
  last_result_at: '2026-08-27T19:40:00.000Z',
  last_no_new_fact_at: '2026-08-27T20:02:00.000Z',
}, now);
assert(existingTaskStillDue.operational,
  'a revisão sem fato novo não conclui nem oculta tarefa oficial vencida');


 // R03: etiqueta preservada; somente novo fato comprovado pede revisão.
const excludedAt = '2026-08-27T19:00:00Z';
const excludedInbound = { status:'open', needs_reply:true, last_inbound_at:'2026-08-27T20:00:00Z', last_outbound_at:'2026-08-27T18:00:00Z' };
assert(getCrmOutOfQueueReview(excludedInbound, excludedAt, now)==='new_inbound','R03 inbound posterior');
assert(getCrmOutOfQueueReview(excludedInbound,'2026-08-27T20:00:00Z',now)===null,'R03 mesma mensagem não reaparece após nova retirada');
assert(getCrmOutOfQueueReview({...excludedInbound,last_outbound_at:'2026-08-27T20:01:00Z'},excludedAt,now)===null,'R03 resposta posterior não reabre');
assert(getCrmOutOfQueueReview({...excludedInbound,commercial_opt_out:true},excludedAt,now)===null,'R03 opt-out preservado');
assert(getCrmOutOfQueueReview(excludedInbound,null,now)===null,'R03 data de retirada desconhecida');
assert(getCrmOutOfQueueReview({...excludedInbound,last_inbound_at:'2026-08-28T20:00:00Z'},excludedAt,now)===null,'R03 data futura inválida');
const excludedTask = { status:'resolved', official_task_present:true, next_action_date:'2026-08-27T20:00:00Z' };
assert(getCrmOutOfQueueReview(excludedTask,excludedAt,now)==='due_commitment','R03 tarefa oficial devida após retirada');
assert(getCrmOutOfQueueReview({...excludedTask,official_task_present:false},excludedAt,now)===null,'R03 intenção sem tarefa não reabre');
assert(getCrmOutOfQueueReview({...excludedTask,next_action_date:'2026-08-27T20:30:00Z'},excludedAt,now)===null,'R03 compromisso futuro não antecipa');
assert(getCrmOutOfQueueReview(excludedTask,'2026-08-27T20:05:00Z',now)===null,'R03 compromisso já conhecido na retirada não reaparece');
assert(getCrmOutOfQueueReview({status:'open',return_at:'2026-08-27T20:00:00Z'},excludedAt,now)==='due_commitment','R03 retorno de fato devido');
assert(getCrmOutOfQueueReview({status:'resolved',reactivation_at:'2026-08-27T20:00:00Z'},excludedAt,now)==='due_commitment','R03 reativação devida');
assert(getCrmOutOfQueueReview({...excludedTask,last_outbound_at:'2026-08-27T20:01:00Z'},excludedAt,now)==='due_commitment','R03 envio não conclui tarefa');
assert(getCrmOutOfQueueReview({...excludedTask,status:'open',needs_reply:true,last_inbound_at:'2026-08-27T18:00:00Z'},excludedAt,now)==='due_commitment','R03 P0 anterior não oculta tarefa oficial que venceu depois da retirada');

assert(getCrmOutOfQueueReview({...excludedInbound,post_exclusion_irrelevant:true},excludedAt,now)===null,'CLEAN-01 não reentra por interação comprovadamente irrelevante');
assert(getCrmOutOfQueueReview({...excludedInbound,...excludedTask,post_exclusion_irrelevant:true},excludedAt,now)==='due_commitment','CLEAN-01 preserva tarefa devida');

assert(getCrmOutOfQueueReview({...excludedInbound,post_exclusion_irrelevant:true,return_at:'2026-08-27T19:30:00Z'},excludedAt,now)==='due_commitment','CLEAN-01 retorno devido não é mascarado por agradecimento');
assert(getCrmOutOfQueueReview({...excludedInbound,post_exclusion_irrelevant:true,reactivation_at:'2026-08-27T19:30:00Z'},excludedAt,now)==='due_commitment','CLEAN-01 reativação devida não é mascarada');
