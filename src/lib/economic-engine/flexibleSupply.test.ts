import { planFlexibleSupply, type FlexibleSupplyOption } from './flexibleSupply';

const equal = (actual: unknown, expected: unknown, label: string) => {
  if (!Object.is(actual, expected)) throw Error(label + ': ' + String(actual) + ' != ' + String(expected));
};
const near = (actual: number | null, expected: number, label: string) => {
  if (actual === null || Math.abs(actual - expected) > 1e-8) throw Error(label);
};
const ivoti: FlexibleSupplyOption = {
  productId: 'ivoti', variantId: null, unit: 'g', availableQuantity: 1000,
  receivedAt: '2026-12-08', referenceUnitCost: 84.9 / 9800, referenceSourceId: 'PC-00065',
};
const aurea: FlexibleSupplyOption = {
  productId: 'aurea', variantId: null, unit: 'g', availableQuantity: 3000,
  receivedAt: '2026-12-18', referenceUnitCost: 81.9 / 9800, referenceSourceId: 'PC-00072',
};
const base = { quantityPerUnit: 22, outputQuantity: 100, unit: 'g', asOf: '2026-12-19', options: [aurea, ivoti] };
const suggested = planFlexibleSupply(base);
equal(suggested.requiredQuantity, 2200, 'BOM 22g por Alfajor');
equal(suggested.allocations[0]?.productId, 'ivoti', 'FIFO primeiro');
equal(suggested.allocations[0]?.quantity, 1000, 'Ivoti até saldo');
equal(suggested.allocations[1]?.quantity, 1200, 'Áurea completa');
near(suggested.estimatedCost, 1000 * 84.9 / 9800 + 1200 * 81.9 / 9800, 'custo ponderado');

const manual = planFlexibleSupply({ ...base, manualAllocations: [
  { productId: 'aurea', variantId: null, quantity: 1700 },
  { productId: 'ivoti', variantId: null, quantity: 500 },
] });
equal(manual.allocations[0]?.productId, 'aurea', 'seleção manual prevalece');
near(manual.estimatedCost, 1700 * 81.9 / 9800 + 500 * 84.9 / 9800, 'custo manual');

const adjusted = planFlexibleSupply({ ...base, quantityPerUnit: 20 });
equal(adjusted.requiredQuantity, 2000, 'quantidade operacional editável sem mudar BOM');
equal(planFlexibleSupply(base).requiredQuantity, 2200, 'BOM original não alterada');

const fefo = planFlexibleSupply({ ...base, options: [
  { ...ivoti, expiresAt: '2027-01-20' }, { ...aurea, expiresAt: '2027-01-05' },
] });
equal(fefo.allocations[0]?.productId, 'aurea', 'FEFO vence primeiro');
equal(planFlexibleSupply({ ...base, options: [{ ...ivoti, blocked: true }, aurea] }).allocations[0]?.productId, 'aurea', 'bloqueado excluído');
equal(planFlexibleSupply({ ...base, options: [{ ...ivoti, expiresAt: '2026-12-18' }, aurea] }).allocations[0]?.productId, 'aurea', 'vencido excluído');
equal(planFlexibleSupply({ ...base, options: [{ ...ivoti, availableQuantity: 0 }, aurea] }).allocations[0]?.productId, 'aurea', 'sem estoque excluído');
equal(planFlexibleSupply({ ...base, options: [{ ...ivoti, unit: 'kg' }, aurea] }).allocations[0]?.productId, 'aurea', 'unidade incompatível excluída');
equal(planFlexibleSupply({ ...base, options: [{ ...ivoti, availableQuantity: 300 }] }).unallocatedQuantity, 1900, 'insuficiência sinalizada');
equal(planFlexibleSupply({ ...base, options: [{ ...ivoti, availableQuantity: 300 }] }).estimatedCost, null, 'não apresentar custo total incompleto');
equal(planFlexibleSupply({ ...base, options: [{ ...ivoti, referenceUnitCost: null }] }).estimatedCost, null, 'não inventar custo');
equal(planFlexibleSupply({ ...base, options: [{ ...ivoti, receivedAt: null, expiresAt: null }] }).warnings.some(w => w.includes('datas')), true, 'sem ordem comprovável');
equal(planFlexibleSupply({ ...base, manualAllocations: [{ productId: 'ivoti', variantId: null, quantity: 1200 }] }).warnings.some(w => w.includes('saldo')), true, 'manual avisa saldo insuficiente');
equal(planFlexibleSupply({ ...base, manualAllocations: [{ productId: 'aurea', variantId: null, quantity: 2300 }] }).warnings.some(w => w.includes('acima')), true, 'ajuste acima do padrão sinalizado');
let rejected = false;
try {
  planFlexibleSupply({ ...base, manualAllocations: [{ productId: 'outro', variantId: null, quantity: 100 }] });
} catch { rejected = true; }
equal(rejected, true, 'não inventar equivalência de marca');
rejected = false;
try {
  planFlexibleSupply({ ...base, manualAllocations: [{ productId: 'ivoti', variantId: null, quantity: -1 }] });
} catch { rejected = true; }
equal(rejected, true, 'quantidade inválida');

console.log('flexibleSupply: testes de sugestão, mistura, ajuste, segurança e custo OK');
