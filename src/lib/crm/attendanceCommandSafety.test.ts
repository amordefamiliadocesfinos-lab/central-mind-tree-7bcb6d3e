import { createAttendanceWriteGate, isConfirmedAttendanceMutation, confirmCrmWriteReadback, hasConfirmedCrmTask, classifyCrmTaskDisplayStatus, finalizeCrmWriteReceipt, listCrmSessionReceipts, type CrmWriteReceipt } from './attendanceCommandSafety';
function assert(ok: unknown, message: string): asserts ok { if (!ok) throw Error('CRM D-01: ' + message); }

assert(isConfirmedAttendanceMutation({ id: 'c-1' }, 'c-1'), 'linha efetivamente alterada');
assert(!isConfirmedAttendanceMutation(null, 'c-1'), 'UPDATE de zero linhas não é sucesso');
assert(!isConfirmedAttendanceMutation(undefined, 'c-1'), 'resposta ausente não é sucesso');
assert(!isConfirmedAttendanceMutation({ id: 'c-2' }, 'c-1'), 'não confirmar conversa errada');
assert(!isConfirmedAttendanceMutation({ id: 'c-1' }, null), 'sem ID de conversa não gravar');
const gate = createAttendanceWriteGate();
assert(!gate.locked(), 'começa destravada');
assert(gate.acquire(), 'primeira operação entra');
assert(gate.locked() && !gate.acquire(), 'segunda operação simultânea bloqueada');
gate.release();
assert(!gate.locked() && gate.acquire(), 'após finalizar permite nova operação');
gate.release();
console.log('attendanceCommandSafety.test: OK');

const due = '2026-12-03T12:00:00Z';
const receipt: CrmWriteReceipt = { contactId:'a', conversationId:'c', kind:'result', label:'Interesse', dueAt:due, actionTitle:'Retomar', resultCode:'CRM-RES-001', recordedAt:'2026-12-02T20:00:00Z', status:'reading' };
const snapshot = { id:'a', conversation_id:'c', last_result_code:'CRM-RES-001', last_result_at:'2026-12-02T20:00:00+00:00', official_task_present:true, next_action_title:'Retomar', next_action_text:'Retomar', next_action_date:due, return_at:due, attendance_state:'retornar_em' };
assert(confirmCrmWriteReadback(receipt, snapshot), 'R06: Resultado e obrigação oficial correspondem ao registro');
assert(!confirmCrmWriteReadback(receipt, {...snapshot,last_result_at:'2026-12-01T20:00:00Z'}), 'R06: mesmo código antigo não comprova nova gravação');
assert(!confirmCrmWriteReadback(receipt, {...snapshot,conversation_id:'outra'}), 'R06: outro contexto não comprova gravação');
assert(!confirmCrmWriteReadback(receipt, null), 'R06: leitura ausente não comprova');
assert(!confirmCrmWriteReadback({...receipt,status:'uncertain'}, snapshot), 'R06: efeito incerto não vira sucesso por coincidência');
assert(!confirmCrmWriteReadback(receipt, {...snapshot,official_task_present:false}), 'R06: projeção legada não prova tarefa oficial');
assert(confirmCrmWriteReadback({...receipt,dueAt:null}, {...snapshot,official_task_present:false,next_action_date:null}), 'R06: ação sem data não fabrica tarefa');
const snooze = {...receipt,kind:'snooze' as const};
assert(confirmCrmWriteReadback(snooze,snapshot) && !confirmCrmWriteReadback(snooze,{...snapshot,return_at:null}), 'R06: adiamento exige tarefa e retorno coerentes');
const expectation={contactId:'a',source:'crm_next_action',title:'Retomar',day:'2026-12-03',time:'09:00'};
const task={contact_id:'a',source:'crm_next_action',title:'Retomar',status:'pendente',scheduled_date:'2026-12-03',scheduled_time:'09:00:00'};
assert(hasConfirmedCrmTask(expectation,[task]), 'R06: readback oficial título/data/hora');
assert(!hasConfirmedCrmTask(expectation,[task,task]) && !hasConfirmedCrmTask(expectation,null), 'R06: duplicidade e leitura ausente não confirmam');
assert(!hasConfirmedCrmTask(expectation,[{...task,contact_id:'b'}]) && !hasConfirmedCrmTask(expectation,[{...task,scheduled_time:'10:00'}]), 'R06: contexto/prazo divergente não confirma');

assert(classifyCrmTaskDisplayStatus('concluído') === 'historical' && classifyCrmTaskDisplayStatus('concluida') === 'historical', 'RR01: retorno anterior encerrado não é obrigação atual');
assert(classifyCrmTaskDisplayStatus('pendente') === 'active' && classifyCrmTaskDisplayStatus('andamento') === 'active', 'RR01: manter tarefa legítima ativa');
assert(classifyCrmTaskDisplayStatus(null) === 'review' && classifyCrmTaskDisplayStatus('cancelado') === 'review', 'RR01: não inferir situação desconhecida');

const timed: CrmWriteReceipt = {...receipt, startedAtMs: 100, startedAt:'2026-12-02T20:00:00Z', sessionScope:'auth-a|operator-a'};
const confirmedAt = '2026-12-02T20:00:15Z';
const readback = finalizeCrmWriteReceipt(timed, snapshot, 15100, confirmedAt);
assert(readback?.elapsedMs === 15000 && readback.status === 'confirmed' && readback.confirmedAt === confirmedAt, 'RR05: latência integral desde início, inclui espera pela releitura');
assert(finalizeCrmWriteReceipt(timed, null, 8100, confirmedAt) === null && timed.startedAtMs === 100, 'RR05: leitura ausente não reinicia cronômetro');
assert(finalizeCrmWriteReceipt({...timed,status:'uncertain'}, snapshot, 15100, confirmedAt) === null, 'RR05: efeito incerto nunca vira confirmação por coincidência');
assert(finalizeCrmWriteReceipt(readback!, snapshot, 16100, confirmedAt) === null, 'RR05: não substituir primeira confirmação');
assert(finalizeCrmWriteReceipt({...timed,startedAtMs:undefined}, snapshot, 15100, confirmedAt)?.elapsedMs === undefined, 'RR05: sem início não inventar latência');
assert(finalizeCrmWriteReceipt(timed, snapshot, 50, confirmedAt)?.elapsedMs === undefined, 'RR05: relógio inválido não cria latência negativa');
const later: CrmWriteReceipt = {...timed,contactId:'b',conversationId:'d',startedAtMs:200,status:'reading'};
const journal = {'a|c':readback!, 'b|d':later, 'e|f':{...timed,contactId:'e',conversationId:'f',sessionScope:'other'}, 'wrong-key':timed};
const entries = listCrmSessionReceipts(journal,'auth-a|operator-a');
assert(entries.length === 2 && entries[0][0] === 'b|d' && entries[1][1] === readback, 'RR05: comprovante anterior acessível ao avançar; ordenação e identidade');
assert(listCrmSessionReceipts(journal,null).length === 0 && listCrmSessionReceipts(journal,'other').length === 1, 'RR05: isolar mudança de identidade');

assert(hasConfirmedCrmTask({...expectation,assignedTo:'user-a'},[{...task,assigned_to:'user-a'}]), 'S2: responsável escolhido conferido');
assert(!hasConfirmedCrmTask({...expectation,assignedTo:'user-a'},[{...task,assigned_to:'user-b'}]), 'S2: responsável divergente não confirma');
assert(!hasConfirmedCrmTask({...expectation,assignedTo:null},[task]) && hasConfirmedCrmTask({...expectation,assignedTo:null},[{...task,assigned_to:null}]), 'S2: ausência de leitura não confirma retirada explícita');

import { isConfirmedAttendanceConclusion } from './attendanceCommandSafety';
const closed = {id:'conversation-a',contact_id:'contact-a',status:'resolved',attendance_state:'concluido',needs_reply:false,unread_count:0,resolved_at:'2026-12-10T20:00:00+00:00'};
const closedAt = '2026-12-10T20:00:00Z';
assert(isConfirmedAttendanceConclusion(closed,'contact-a','conversation-a',closedAt),'CLEAN-07 conclusão exata');
assert(!isConfirmedAttendanceConclusion({...closed,id:'conversation-b'},'contact-a','conversation-a',closedAt),'CLEAN-07 conversa errada');
assert(!isConfirmedAttendanceConclusion({...closed,contact_id:'contact-b'},'contact-a','conversation-a',closedAt),'CLEAN-07 contato errado');
assert(!isConfirmedAttendanceConclusion({...closed,status:'open',needs_reply:true},'contact-a','conversation-a',closedAt),'CLEAN-07 reabertura concorrente');
assert(!isConfirmedAttendanceConclusion({...closed,resolved_at:'2026-12-09T20:00:00Z'},'contact-a','conversation-a',closedAt),'CLEAN-07 conclusão anterior não comprova nova');
assert(!isConfirmedAttendanceConclusion(null,'contact-a','conversation-a',closedAt),'CLEAN-07 leitura ausente');
