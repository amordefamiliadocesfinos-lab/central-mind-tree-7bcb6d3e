/**
 * OPE E05.1 — Planejamento CONSULTIVO de insumos alternativos.
 * Não modifica BOM, produção, compras ou estoque. Não presume equivalência
 * entre marcas: o chamador informa explicitamente as identidades autorizadas.
 */
export type FlexibleSupplyOption = {
  productId: string;
  variantId: string | null;
  unit: string;
  availableQuantity: number | null;
  expiresAt?: string | null;
  receivedAt?: string | null;
  referenceUnitCost: number | null;
  referenceSourceId?: string | null;
  blocked?: boolean;
};

export type FlexibleSupplyAllocation = {
  productId: string;
  variantId: string | null;
  quantity: number;
};

export type FlexibleSupplyResult = {
  requiredQuantity: number;
  allocations: (FlexibleSupplyAllocation & { referenceCost: number | null; referenceSourceId: string | null })[];
  unallocatedQuantity: number;
  estimatedCost: number | null;
  warnings: string[];
};

const key = (productId: string, variantId: string | null) => JSON.stringify([productId, variantId]);
const validDate = (value?: string | null) => value && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;
const round = (n: number) => Math.round(n * 1e9) / 1e9;
const validQuantity = (n: number) => Number.isFinite(n) && n >= 0;
const usable = (o: FlexibleSupplyOption, unit: string, asOf: string) =>
  !o.blocked && o.unit === unit && o.availableQuantity !== null &&
  validQuantity(o.availableQuantity) && o.availableQuantity > 0 &&
  (validDate(o.expiresAt) === null || validDate(o.expiresAt)! >= Date.parse(asOf));

/**
 * Sugere FEFO com validade confiável; sem validade, FIFO por entrada conhecida.
 * Opções sem datas continuam elegíveis, mas por último e com alerta.
 * A seleção explícita do operador sempre prevalece sobre a sugestão.
 */
export function planFlexibleSupply(input: {
  quantityPerUnit: number;
  outputQuantity: number;
  unit: string;
  asOf: string;
  options: FlexibleSupplyOption[];
  manualAllocations?: FlexibleSupplyAllocation[];
}): FlexibleSupplyResult {
  const { quantityPerUnit, outputQuantity, unit, asOf, options, manualAllocations } = input;
  if (!validQuantity(quantityPerUnit) || !validQuantity(outputQuantity) || !Number.isFinite(Date.parse(asOf))) {
    throw Error('Quantidade ou data de referência inválida');
  }
  const requiredQuantity = round(quantityPerUnit * outputQuantity);
  if (!Number.isFinite(requiredQuantity)) throw Error('Quantidade total inválida');
  const warnings: string[] = [];
  const identities = new Set<string>();
  for (const option of options) {
    const id = key(option.productId, option.variantId);
    if (identities.has(id)) throw Error('Alternativa duplicada: identidade deve ser única');
    identities.add(id);
  }
  const ordered = [...options].filter(o => usable(o, unit, asOf)).sort((a, b) => {
    const expiryA = validDate(a.expiresAt), expiryB = validDate(b.expiresAt);
    if (expiryA !== null && expiryB !== null && expiryA !== expiryB) return expiryA - expiryB;
    if (expiryA !== null && expiryB === null) return -1;
    if (expiryB !== null && expiryA === null) return 1;
    const entryA = validDate(a.receivedAt), entryB = validDate(b.receivedAt);
    if (entryA !== null && entryB !== null && entryA !== entryB) return entryA - entryB;
    if (entryA !== null && entryB === null) return -1;
    if (entryB !== null && entryA === null) return 1;
    return key(a.productId, a.variantId).localeCompare(key(b.productId, b.variantId));
  });
  const requested: FlexibleSupplyAllocation[] = [];
  if (manualAllocations) {
    for (const item of manualAllocations) {
      if (!Number.isFinite(item.quantity) || item.quantity <= 0) throw Error('Quantidade manual inválida');
      const match = options.find(o => key(o.productId, o.variantId) === key(item.productId, item.variantId));
      if (!match) throw Error('Matéria-prima não aprovada para esta função');
      if (match.unit !== unit) throw Error('Unidade incompatível');
      if (match.blocked || (validDate(match.expiresAt) !== null && validDate(match.expiresAt)! < Date.parse(asOf))) {
        throw Error('Matéria-prima bloqueada ou vencida');
      }
      requested.push(item);
      if (match.availableQuantity === null) warnings.push('Saldo não verificado: ' + match.productId);
      else if (item.quantity > match.availableQuantity) warnings.push('Quantidade superior ao saldo informado: ' + match.productId);
    }
    if (round(requested.reduce((sum, item) => sum + item.quantity, 0)) > requiredQuantity) {
      warnings.push('Consumo acima da quantidade padrão da receita');
    }
  } else {
    let remaining = requiredQuantity;
    for (const option of ordered) {
      if (remaining <= 0) break;
      const quantity = round(Math.min(remaining, option.availableQuantity!));
      if (quantity > 0) requested.push({ productId: option.productId, variantId: option.variantId, quantity });
      remaining = round(remaining - quantity);
    }
    if (options.some(o => !o.receivedAt && !o.expiresAt)) warnings.push('Ordem de consumo parcialmente estimada: faltam datas de entrada/validade');
  }
  const allocations = requested.map(item => {
    const option = options.find(o => key(o.productId, o.variantId) === key(item.productId, item.variantId))!;
    const cost = option.referenceUnitCost;
    const referenceCost = cost !== null && Number.isFinite(cost) && cost >= 0 ? round(item.quantity * cost) : null;
    if (referenceCost === null) warnings.push('Sem custo de aquisição verificável: ' + item.productId);
    return { ...item, referenceCost, referenceSourceId: option.referenceSourceId ?? null };
  });
  const allocated = round(requested.reduce((sum, item) => sum + item.quantity, 0));
  const unallocatedQuantity = round(Math.max(0, requiredQuantity - allocated));
  if (unallocatedQuantity > 0) warnings.push('Quantidade não atendida pela sugestão/seleção');
  const estimatedCost = allocations.length > 0 && unallocatedQuantity === 0 && allocations.every(a => a.referenceCost !== null)
    ? round(allocations.reduce((sum, a) => sum + a.referenceCost!, 0)) : null;
  return { requiredQuantity, allocations, unallocatedQuantity, estimatedCost, warnings };
}
