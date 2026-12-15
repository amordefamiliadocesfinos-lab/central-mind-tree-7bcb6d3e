import { formatCrmResultNextActionDate, getCrmResultScheduledFor, filterCrmResultsKeepingSelection, isCanonicalCrmResultCode, resolveCrmAttendanceOpenRequest } from './resultRegistrationPresentation';
import { formatCrmSaleFeedback } from './saleFeedback';
import { filterCrmResults } from './resultSearch';
import { CRM_CANONICAL_RESULTS } from './canonical/results';

function assert(value: unknown, label: string): asserts value {
  if (!value) throw new Error('CRM uso real — ' + label);
}

const date = '2026-10-19';
assert(getCrmResultScheduledFor('CRM-RES-022', date, '') === date,
  'data-only é permitida para Retorno combinado');
assert(getCrmResultScheduledFor('CRM-RES-022', date, '13:30') === '2026-10-19T13:30',
  'horário explícito preservado no Retorno combinado');
assert(getCrmResultScheduledFor('CRM-RES-027', date, '13:30') === null,
  'troca para Experiência neutra não pode transportar data de Retorno combinado');
assert(getCrmResultScheduledFor('CRM-RES-004', date, '') === null,
  'troca para Nova necessidade não pode transportar uma data escondida');
assert(getCrmResultScheduledFor('CRM-RES-022', '', '') === null,
  'ausência de data não agenda retorno');
assert(formatCrmResultNextActionDate('2026-10-19T03:00:00.000Z', date) === ' em 19/10 (ao longo do dia)',
  'data sem horário não deve aparecer como agendamento à meia-noite');
const withExplicitTime = formatCrmResultNextActionDate('2026-10-19T16:30:00.000Z', '2026-10-19T13:30');
assert(/^ em \d{2}\/\d{2} \d{2}:\d{2}$/.test(withExplicitTime),
  'horário declarado permanece visível');
assert(formatCrmResultNextActionDate(null, date) === '', 'ausência de data não gera rótulo');
// C2 — catálogo soberano completo, busca não destrutiva e normalização.
assert(CRM_CANONICAL_RESULTS.length === 33, 'continuam existindo exatamente os 33 Resultados oficiais');
assert(filterCrmResults(CRM_CANONICAL_RESULTS, '').length === 33, 'busca vazia apresenta todos os 33');
assert(filterCrmResults(CRM_CANONICAL_RESULTS, '025').some(r => r.code === 'CRM-RES-025'), 'busca por código encontra 025');
assert(filterCrmResults(CRM_CANONICAL_RESULTS, 'PROBLEMA').some(r => r.code === 'CRM-RES-025'), 'busca por nome encontra resolução');
assert(filterCrmResults(CRM_CANONICAL_RESULTS, 'retorno').some(r => r.code === 'CRM-RES-022'), 'retorno combinado pesquisável');
assert(filterCrmResults(CRM_CANONICAL_RESULTS, 'xxxxxxxxsemresultado').length === 0, 'busca não cria resultado novo');
// C1 — estado comercial e anexos como eventos distintos de quitação.
const c1Pending = formatCrmSaleFeedback({ paymentStatus: 'pendente', documentsTotal: 2, documentsAttached: 1 });
assert(c1Pending.includes('pagamento a receber') && c1Pending.includes('1/2'),
  'C1: pagamento pendente e anexo parcial são explícitos.');
assert(formatCrmSaleFeedback({ paymentStatus: 'pendente', documentsTotal: 2, documentsAttached: 0 }).includes('0/2'),
  'C1: nenhum documento anexado não pode parecer sucesso.');
const c1Paid = formatCrmSaleFeedback({ paymentStatus: 'pago', documentsTotal: 0, documentsAttached: 0 });
assert(c1Paid.includes('marcado como pago') && !c1Paid.includes('documentos'),
  'C1: status pago vem do formulário, sem comprovação de liquidação.');
console.log('resultRegistrationPresentation.test: OK');

const selected032 = 'CRM-RES-032';
assert(filterCrmResultsKeepingSelection(CRM_CANONICAL_RESULTS, '032', selected032).some(r => r.code === selected032), 'RR04: busca por código mantém seleção 032');
assert(filterCrmResultsKeepingSelection(CRM_CANONICAL_RESULTS, 'zzzzzz', selected032).map(r => r.code).join() === selected032, 'RR04: filtro sem correspondência mantém opção selecionada');
assert(filterCrmResultsKeepingSelection(CRM_CANONICAL_RESULTS, '022', selected032).some(r => r.code === 'CRM-RES-022') && filterCrmResultsKeepingSelection(CRM_CANONICAL_RESULTS, '022', selected032).some(r => r.code === selected032), 'RR04: pesquisar outro resultado sem apagar seleção');
assert(filterCrmResultsKeepingSelection(CRM_CANONICAL_RESULTS, '', selected032).length === 33, 'RR04: catálogo completo permanece');
assert(!isCanonicalCrmResultCode('') && !isCanonicalCrmResultCode('CRM-RES-034') && isCanonicalCrmResultCode(selected032), 'RR04: só código canônico aceito');
const request = { mode:'outcome' as const, id:1, contextKey:'a|c', presetResultCode:selected032 };
const idle = { request, contextKey:'a|c', activeMode:null, blocked:false };
assert(resolveCrmAttendanceOpenRequest(idle)?.resultCode === selected032 && resolveCrmAttendanceOpenRequest(idle)?.selectionOrigin === 'assistant_prefill_confirmed', 'RR04: sugestão explícita e escopada apenas preenche');
assert(resolveCrmAttendanceOpenRequest({...idle,activeMode:'outcome'}) === null && resolveCrmAttendanceOpenRequest({...idle,activeMode:'snooze'}) === null, 'RR04: atalho concorrente não sobrescreve formulário ativo');
assert(resolveCrmAttendanceOpenRequest({...idle,contextKey:'b|d'}) === null, 'RR04: outra conversa não recebe sugestão antiga');
assert(resolveCrmAttendanceOpenRequest({...idle,blocked:true}) === null, 'RR04: operação bloqueada não abre formulário novo');
assert(resolveCrmAttendanceOpenRequest({...idle,request:{...request,presetResultCode:'invalid'}}) === null, 'RR04: código inválido não abre formulário');
assert(resolveCrmAttendanceOpenRequest({...idle,request:{id:2,mode:'snooze',contextKey:'a|c'}})?.mode === 'snooze', 'RR04: preservar adiamento sem seleção automática');
