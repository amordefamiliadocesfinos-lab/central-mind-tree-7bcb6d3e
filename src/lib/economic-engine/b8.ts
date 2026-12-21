import type { EconomicComponent } from './domain';

export type B8Category =
  | 'B8.1'
  | 'B8.2'
  | 'B8.3'
  | 'B8.4'
  | 'B8.5'
  | 'B8.6'
  | 'B8.7'
  | 'B8.8';

export type B8AllocationDriver =
  | 'revenue'
  | 'physical_volume'
  | 'production_hours'
  | 'capacity'
  | 'cost_center'
  | 'other';

export type B8StructuralFact = {
  id: string;
  category: B8Category;
  name: string;
  observedValue: number;
  periodStart: string;
  periodEnd: string;
  sourceId?: string | null;
  sourceEntity?: string | null;
};

export type B8AllocationMethod =
  | {
      status: 'pending';
      notes?: string | null;
    }
  | {
      status: 'homologated';
      driver: B8AllocationDriver;
      numerator: number;
      denominator: number;
      ruleVersion: string;
      notes?: string | null;
    };

const validNonNegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const isCalendarDay = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
};

// One source per fact and one period for the whole allocation. Do not drop bad rows
// and report a partial pool as if it were complete.
function readStructuralPool(facts: B8StructuralFact[]): number | null {
  const { periodStart, periodEnd } = facts[0];
  if (!isCalendarDay(periodStart) || !isCalendarDay(periodEnd) || periodStart > periodEnd) return null;
  const factIds = new Set<string>();
  const sources = new Set<string>();
  let total = 0;
  for (const fact of facts) {
    const id = fact.id.trim();
    const source = JSON.stringify([fact.sourceEntity?.trim() || 'financial_entries', fact.sourceId?.trim() || id]);
    if (!id || factIds.has(id) || sources.has(source) || !validNonNegative(fact.observedValue) ||
        fact.periodStart !== periodStart || fact.periodEnd !== periodEnd) return null;
    factIds.add(id);
    sources.add(source);
    total += fact.observedValue;
    if (!Number.isFinite(total)) return null;
  }
  return total;
}

export function buildB8Components(input: {
  facts: B8StructuralFact[];
  allocation: B8AllocationMethod;
}): EconomicComponent[] {
  if (input.facts.length === 0) {
    return [{
      id: 'b8:pool:pending',
      economicKey: 'b8:pool:pending',
      block: 'B8',
      subcategory: 'B8.P',
      itemName: 'Estrutura / overhead',
      amount: null,
      currency: 'BRL',
      unit: 'periodo',
      effect: 'COST',
      numericNature: 'FUTURE_UNDEFINED',
      costState: 'APPLICABLE_VALUE_PENDING',
      knowledgeState: 'UNKNOWN',
      incidence: 'I-M',
      sourceDomain: 'Financeiro/Estrutura',
      sourceEntity: 'financial_entries',
      notes: 'Gastos estruturais ainda não consolidados para o período.',
    }];
  }

  const pool = readStructuralPool(input.facts);
  if (pool === null) {
    return [{
      id: 'b8:pool:invalid',
      economicKey: 'b8:pool:invalid',
      block: 'B8',
      subcategory: 'B8.P',
      itemName: 'Pool estrutural a revisar',
      amount: null,
      currency: 'BRL',
      unit: 'periodo',
      effect: 'COST',
      numericNature: 'FUTURE_UNDEFINED',
      costState: 'APPLICABLE_VALUE_PENDING',
      knowledgeState: 'UNKNOWN',
      incidence: 'I-M',
      sourceDomain: 'Financeiro/Estrutura',
      sourceEntity: 'financial_entries',
      notes: 'Período, origem ou valor do pool inconsistente. Nenhum subtotal nem rateio foi presumido.',
    }];
  }
  const totalObserved = pool;

  if (input.allocation.status === 'pending') {
    return [{
      id: 'b8:allocation:pending',
      economicKey: 'b8:allocation:pending',
      block: 'B8',
      subcategory: 'B8.P',
      itemName: 'Rateio estrutural pendente',
      amount: null,
      currency: 'BRL',
      unit: 'escopo',
      effect: 'COST',
      numericNature: 'OBSERVED_CURRENT',
      costState: 'METHODOLOGY_PENDING',
      knowledgeState: 'UNKNOWN',
      incidence: 'I-M',
      sourceDomain: 'Financeiro/Estrutura',
      sourceEntity: 'financial_entries',
      notes:
        'Pool estrutural observado: R$ ' + totalObserved.toFixed(6) +
        '. O valor não é atribuído ao produto/oferta sem metodologia homologada.' +
        (input.allocation.notes ? ' ' + input.allocation.notes : ''),
    }];
  }

  const { numerator, denominator, ruleVersion } = input.allocation;
  if (!validNonNegative(denominator) || denominator === 0 ||
      !validNonNegative(numerator) || numerator > denominator || !ruleVersion.trim()) {
    return [{
      id: 'b8:allocation:invalid',
      economicKey: 'b8:allocation:invalid:' + input.allocation.ruleVersion,
      block: 'B8',
      subcategory: 'B8.P',
      itemName: 'Rateio estrutural inválido',
      amount: null,
      currency: 'BRL',
      unit: 'escopo',
      effect: 'COST',
      numericNature: 'HOMOLOGATED',
      costState: 'METHODOLOGY_PENDING',
      knowledgeState: 'UNKNOWN',
      incidence: 'I-M',
      sourceDomain: 'Precificação',
      sourceEntity: 'allocation_rule',
      ruleVersion: input.allocation.ruleVersion,
      notes: 'A versão da regra e a participação do escopo no total do período precisam ser válidas.',
    }];
  }

  const share = numerator / denominator;
  const allocated = totalObserved * share;

  return [{
    id: 'b8:allocation:' + input.allocation.ruleVersion,
    economicKey: 'b8:allocation:' + input.allocation.ruleVersion,
    block: 'B8',
    subcategory: 'B8.A',
    itemName: 'Overhead estrutural alocado',
    amount: allocated,
    currency: 'BRL',
    unit: 'escopo',
    effect: 'COST',
    numericNature: 'DERIVED',
    costState: 'APPLICABLE_WITH_VALUE',
    knowledgeState: 'KNOWN',
    incidence: 'I-M',
    driver: input.allocation.driver,
    quantity: input.allocation.numerator,
    conversionFactor: share,
    sourceDomain: 'Financeiro + Precificação',
    sourceEntity: 'allocation_rule',
    ruleVersion: input.allocation.ruleVersion,
    notes:
      'Pool observado: R$ ' + totalObserved.toFixed(6) +
      '. Driver ' + input.allocation.driver +
      '; participação ' + share.toFixed(8) + '.',
  }];
}
