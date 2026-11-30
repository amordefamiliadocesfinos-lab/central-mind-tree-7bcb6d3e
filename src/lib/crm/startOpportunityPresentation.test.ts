import { resolveStartOpportunityDisplayState, type StartOpportunityPresentationInput } from './startOpportunityPresentation';
import { summarizeStartBlockedReasons } from './startBlockedReasons';

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error('CRM C2-04: ' + message);
}

const baseline: StartOpportunityPresentationInput = {
  isLoading: false, analyzedCount: 8, hasRecommendation: false,
  hasMore: true, error: null, candidates: [{ state: 'no_signal' }],
};
function caseIs(
  name: string, patch: Partial<StartOpportunityPresentationInput>,
  expected: ReturnType<typeof resolveStartOpportunityDisplayState>,
) {
  const actual = resolveStartOpportunityDisplayState({ ...baseline, ...patch });
  assert(actual === expected, `${name}: esperado ${expected}, recebido ${actual}`);
}
caseIs('Início assíncrono não representa zero', { isLoading: true, analyzedCount: 0, candidates: [] }, 'loading');
caseIs('Existe destaque comprovado', { hasRecommendation: true }, 'recommended');
caseIs('Erro total nunca equivale a ausência', { analyzedCount: 0, hasMore: true, error: 'falha', candidates: [] }, 'error');
caseIs('Falha individual impõe cautela', { candidates: [{ state: 'no_signal' }, { state: 'error' }] }, 'error');
caseIs('Evidência insuficiente prevalece sobre sem sinal', { candidates: [{ state: 'no_signal' }, { state: 'insufficient' }] }, 'insufficient');
caseIs('Impedimento preservado', { candidates: [{ state: 'blocked' }] }, 'blocked');
caseIs('Sem sinal verificado', {}, 'no_signal');
caseIs('Recorte sem registros', { analyzedCount: 0, hasMore: false, candidates: [] }, 'empty');
caseIs('Antes da primeira consulta não existe zero comprovado', { analyzedCount: 0, hasMore: true, candidates: [] }, 'loading');
caseIs('Candidato verificado preserva destaque mesmo com outras falhas', {
  hasRecommendation: true, candidates: [{ state: 'available' }, { state: 'error' }],
}, 'recommended');
caseIs('Falha de lote após resultados preservados', { error: 'indisponível', candidates: [{ state: 'no_signal' }] }, 'error');

// C3: o resumo tem apenas motivos/contagens, sem IDs e sem novo cadastro.
const summaries = summarizeStartBlockedReasons([
  { state: 'blocked', reason: 'Tarefa oficial pendente' },
  { state: 'blocked', reason: 'Tarefa oficial pendente' },
  { state: 'blocked', reason: 'Opt-out comercial' },
  { state: 'no_signal', reason: 'Nenhum sinal' },
]);
assert(summaries.length === 2 && summaries[0].count === 2 && summaries[0].reason === 'Tarefa oficial pendente',
  'C3: impedimentos iguais devem aparecer agrupados, sem confundir ausência de sinal.');
assert(summarizeStartBlockedReasons([{ state: 'available', reason: 'Venda possível' }]).length === 0,
  'C3: oportunidade válida não vira impedimento.');
console.log('startOpportunityPresentation.test: OK');
