import type { EconomicComponent, EconomicIncidence } from './domain';
import { resolveCostReference, type ReferenceSource, type ReferenceCandidate, type ReferenceCandidates } from './costReference';

export type ConfigCostSource = ReferenceSource;
export type ConfigCostCandidate = ReferenceCandidate;

export type EconomicConfiguration = {
  id: string;
  block: 'B2' | 'B3';
  code: string;
  name: string;
  isZeroConfirmed: boolean;
  productId: string;
  variantId: string | null;
  commercialPresentationId: string | null;
  notes?: string | null;
};

export type EconomicConfigurationLine = {
  id: string;
  componentProductId: string;
  componentVariantId: string | null;
  componentName: string;
  componentVariantName?: string | null;
  unit?: string | null;
  quantity: number;
  incidence: EconomicIncidence;
  subcategory?: string | null;
  latestPurchase?: ConfigCostCandidate | null;
  variantOverride?: ConfigCostCandidate | null;
  productCost?: ConfigCostCandidate | null;
};

/**
 * B2 é filha da apresentação canônica. B3 é sempre fulfillment por PEDIDO:
 * o trigger produtivo proíbe commercial_presentation_id em B3.
 * Perfis do piloto V1.1 compartilham produto, sem variant_id e sem CP FK;
 * a seleção da família exata acontece separadamente por escopo físico comprovado.
 * B3 genérica legada permanece restrita à variante e fora de kits compostos.
 */
export function matchesEconomicConfigurationScope(
  config: Pick<EconomicConfiguration, 'block' | 'variantId' | 'commercialPresentationId'> & {code?:string},
  scope: { variantId: string | null; commercialPresentationId: string | null; isCompositeKit: boolean },
): boolean {
  if (config.block === 'B2') {
    if(config.code?.startsWith('B2-MATRIZ-V11-ROTULO-'))return config.variantId===null&&config.commercialPresentationId===null&&scope.commercialPresentationId!==null;
    return config.variantId === scope.variantId && config.commercialPresentationId === scope.commercialPresentationId;
  }
  if (config.commercialPresentationId !== null) return false;
  if (config.code?.startsWith('B3-MATRIZ-V11-')) return config.variantId === null;
  return config.variantId === scope.variantId && !scope.isCompositeKit;
}

export type BuildConfiguredBlockInput = {
  configuration: EconomicConfiguration;
  lines: EconomicConfigurationLine[];
  /** Legacy caller: only the block-native incidence (B2 I-A / B3 I-P). */
  occurrenceMultiplier?: number;
  occurrences?: { presentations?: number | null; orders?: number | null; volumes?: number | null };
};

/** A per-offer B2 consultation must never reuse the order/volume drivers.
 * The ordinary single-order scenario keeps the established behavior. */
export function configurationOccurrencesForScope(
  block:'B2'|'B3', presentations:number, volumes:number|null,
  presentationOnly:boolean,
) {
  const groupedB2=block==='B2'&&presentationOnly;
  return {presentations,orders:groupedB2?null:1,volumes:groupedB2?null:volumes};
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function resolveConfiguredComponentCost(line: ReferenceCandidates) {
  return resolveCostReference(line);
}

export function buildConfiguredBlockComponents(
  input: BuildConfiguredBlockInput,
): EconomicComponent[] {
  const validCount = (value: unknown): number | null => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
  const nativeIncidence = input.configuration.block === 'B2' ? 'I-A' : 'I-P';
  const occurrences = (incidence: EconomicIncidence): number | null => {
    if (input.occurrences) {
      if (incidence === 'I-A') return validCount(input.occurrences.presentations);
      if (incidence === 'I-P') return validCount(input.occurrences.orders);
      if (incidence === 'I-V') return validCount(input.occurrences.volumes);
      return null; // Other drivers need an explicit measurement and contract.
    }
    return incidence === nativeIncidence ? validCount(input.occurrenceMultiplier === undefined ? 1 : input.occurrenceMultiplier) : null;
  };
  const multiplier = occurrences(nativeIncidence);

  if (input.configuration.isZeroConfirmed) {
    return [{
      id: 'cfg-zero:' + input.configuration.id,
      economicKey: 'cfg-zero:' + input.configuration.id,
      block: input.configuration.block,
      subcategory: input.configuration.block + '.0',
      itemCode: input.configuration.code,
      itemName: input.configuration.name,
      amount: multiplier !== null && input.lines.length === 0 ? 0 : null,
      currency: 'BRL',
      unit: input.configuration.block === 'B2' ? 'apresentacao' : 'pedido',
      effect: 'COST',
      numericNature: multiplier !== null && input.lines.length === 0 ? 'HOMOLOGATED' : 'FUTURE_UNDEFINED',
      costState: multiplier !== null && input.lines.length === 0 ? 'PROVEN_ZERO' : 'METHODOLOGY_PENDING',
      knowledgeState: multiplier !== null && input.lines.length === 0 ? 'KNOWN' : 'UNKNOWN',
      incidence: input.configuration.block === 'B2' ? 'I-A' : 'I-P',
      quantity: multiplier,
      sourceDomain: input.configuration.block === 'B2' ? 'Produto/Arquitetura Comercial' : 'Operações/Fulfillment',
      sourceEntity: 'economic_cost_configurations',
      sourceId: input.configuration.id,
      notes: input.configuration.notes ?? 'Configuração explicitamente confirmada com custo zero.',
    }];
  }

  if (input.lines.length === 0) {
    return [{
      id: 'cfg-pending:' + input.configuration.id,
      economicKey: 'cfg-pending:' + input.configuration.id,
      block: input.configuration.block,
      subcategory: input.configuration.block + '.P',
      itemCode: input.configuration.code,
      itemName: input.configuration.name,
      amount: null,
      currency: 'BRL',
      unit: input.configuration.block === 'B2' ? 'apresentacao' : 'pedido',
      effect: 'COST',
      numericNature: 'FUTURE_UNDEFINED',
      costState: 'APPLICABLE_VALUE_PENDING',
      knowledgeState: 'UNKNOWN',
      incidence: input.configuration.block === 'B2' ? 'I-A' : 'I-P',
      sourceDomain: input.configuration.block === 'B2' ? 'Produto/Arquitetura Comercial' : 'Operações/Fulfillment',
      sourceEntity: 'economic_cost_configurations',
      sourceId: input.configuration.id,
      notes: 'Configuração existe, porém sua composição econômica ainda não foi definida.',
    }];
  }

  return input.lines.map<EconomicComponent>((line) => {
    const resolved = resolveConfiguredComponentCost(line);
    const count = occurrences(line.incidence);
    const lineQty = positive(line.quantity) ? line.quantity : null;
    const methodKnown = count !== null && lineQty !== null && !!line.unit;
    const rawAmount = methodKnown && resolved.unitCost !== null ? resolved.unitCost * lineQty * count : null;
    const amount = rawAmount !== null && Number.isFinite(rawAmount) ? rawAmount : null;
    const known = amount !== null;

    return {
      id: 'cfg-line:' + line.id,
      economicKey: [
        'cfg',
        input.configuration.block,
        input.configuration.id,
        line.componentProductId,
        line.componentVariantId ?? 'base',
        line.id,
      ].join(':'),
      block: input.configuration.block,
      subcategory: line.subcategory ?? null,
      itemCode: line.componentProductId,
      itemName: line.componentName + (line.componentVariantName ? ' · ' + line.componentVariantName : ''),
      amount,
      currency: 'BRL',
      unit: input.configuration.block === 'B2' ? 'apresentacao' : 'pedido',
      effect: 'COST',
      numericNature: resolved.source === 'latest_purchase'
        ? 'DERIVED'
        : resolved.source === 'variant_override'
          ? 'ESTIMATED'
          : resolved.source === 'product_cost'
            ? 'ESTIMATED'
            : 'FUTURE_UNDEFINED',
      costState: known ? 'APPLICABLE_WITH_VALUE' : !methodKnown ? 'METHODOLOGY_PENDING' : 'APPLICABLE_VALUE_PENDING',
      knowledgeState: known ? 'KNOWN' : 'UNKNOWN',
      incidence: line.incidence,
      nativeGrain: line.unit ?? null,
      driver: input.configuration.block === 'B2' ? 'presentation_configuration' : 'fulfillment_configuration',
      quantity: methodKnown ? lineQty * count : null,
      conversionFactor: count,
      scope: input.configuration.id,
      applicability: input.configuration.name,
      sourceDomain: resolved.source === 'latest_purchase'
        ? 'Operações/Compras'
        : input.configuration.block === 'B2'
          ? 'Produto/Arquitetura Comercial'
          : 'Operações/Fulfillment',
      sourceEntity: resolved.source === 'latest_purchase'
        ? 'purchase_order_items'
        : resolved.source === 'variant_override'
          ? 'product_variants'
          : resolved.source === 'product_cost'
            ? 'products'
            : 'economic_cost_configuration_components',
      sourceId: resolved.sourceId ?? line.id,
      observedAt: resolved.occurredAt ?? null,
      notes: !methodKnown ? 'Quantidade, unidade ou incidência sem driver comprovado no cenário.' : ['product_cost','variant_override'].includes(resolved.source)
        ? 'Referência cadastral estimada usada até existir evidência de aquisição válida.'
        : known
          ? 'Custo resolvido para componente da configuração econômica.'
          : 'Componente configurado sem custo econômico resolvido.',
    };
  });
}
