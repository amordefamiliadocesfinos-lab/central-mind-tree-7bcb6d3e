import { buildGeneralEconomicSnapshot, normalizeB1ForOrder } from './snapshot';
import type { EconomicBlock, EconomicComponent, EconomicRevenueInput } from './domain';

export const ORDER_FORECAST_PREVIEW_VERSION = '1.0.0';

export type ForecastOrderLine = {
  id: string;
  productId: string;
  variantId: string | null;
  physicalQuantity: number;
  physicalUnit: string;
};

export type ForecastB1Input = {
  lineId: string;
  physicalUnit: string;
  components: readonly EconomicComponent[];
};

type SourceLine = {
  lineId: string;
  productId: string;
  variantId: string | null;
  physicalQuantity: number;
  physicalUnit: string;
  componentId: string;
  economicKey: string;
  sourceId: string | null;
};

type ProcessSource = { context: SourceLine; row: EconomicComponent };
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const key = (...parts: (string | null)[]) => JSON.stringify(parts);
const stockUnit = (value: string) => value.trim().toLowerCase();
const byId = <T extends {id:string}>(a:T,b:T) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

function scopedToLine(row: EconomicComponent, line: ForecastOrderLine) {
  const productScope = 'product:' + line.productId + (line.variantId ? ':variant:' + line.variantId : '');
  // Historical B1 loss rows have no scope field, but carry the exact variant in their key.
  const lossKey = 'b1:loss:' + line.productId + ':' + (line.variantId ?? 'base');
  return row.scope === productScope
    || (row.subcategory === 'B1.5' && !row.scope && row.id === lossKey && row.economicKey === lossKey);
}

function processAggregate(processKey: string, sources: readonly ProcessSource[]): EconomicComponent {
  const first = sources[0].row;
  const totalQuantity = sources.reduce((sum, s) => sum + s.context.physicalQuantity, 0);
  const amount = first.amount;
  const consistent = amount !== null && Number.isFinite(amount) && amount >= 0
    && first.knowledgeState === 'KNOWN'
    && sources.every(s => s.row.amount === amount && s.row.knowledgeState === 'KNOWN'
      && s.row.sourceId === first.sourceId && s.row.costState === first.costState
      && s.row.numericNature === first.numericNature && s.row.currency === first.currency);
  const total = consistent && amount !== null ? amount * totalQuantity : null;
  const comparable = total !== null && Number.isFinite(total);
  return {
    ...first,
    id: processKey,
    economicKey: processKey,
    scope: 'product:' + sources[0].context.productId,
    unit: 'pedido_simulado',
    quantity: Number.isFinite(totalQuantity) ? totalQuantity : null,
    conversionFactor: Number.isFinite(totalQuantity) ? totalQuantity : null,
    amount: comparable ? total : null,
    knowledgeState: comparable ? first.knowledgeState : 'UNKNOWN',
    costState: comparable ? first.costState : 'APPLICABLE_VALUE_PENDING',
    numericNature: comparable ? first.numericNature : 'FUTURE_UNDEFINED',
    notes: [first.notes, comparable
      ? 'Processo unitário compartilhado, aplicado uma vez à soma das quantidades físicas cobertas.'
      : 'Processo sem valor compatível em todas as linhas cobertas; não somado.'].filter(Boolean).join(' '),
  };
}

/**
 * In-memory preview based on a caller-provided order and revision. Never writes a
 * snapshot, posts a fact, or infers a revision from UI time. B2–B9 arrive as
 * whole-order components, already using their own incidence/units.
 */
export function buildOrderForecastPreview(input: {
  orderId: string;
  orderRevision: string;
  lines: readonly ForecastOrderLine[];
  b1ByLine: readonly ForecastB1Input[];
  orderComponents: readonly EconomicComponent[];
  revenue?: EconomicRevenueInput | null;
  pendingBlocks?: Partial<Record<EconomicBlock,string>>;
}) {
  const reject = (reason: 'order_identity' | 'order_lines' | 'b1_coverage' | 'b1_grain' | 'b1_duplicate') => ({ ready:false as const,reason });
  if (!text(input.orderId) || !text(input.orderRevision)) return reject('order_identity');
  if (input.lines.length === 0 || input.lines.some(line =>
    !text(line.id) || !text(line.productId) || !text(line.physicalUnit)
    || !Number.isFinite(line.physicalQuantity) || line.physicalQuantity <= 0)
    || new Set(input.lines.map(line => line.id)).size !== input.lines.length) return reject('order_lines');

  const byLine = new Map(input.b1ByLine.map(row => [row.lineId,row]));
  if (byLine.size !== input.b1ByLine.length || byLine.size !== input.lines.length
    || input.lines.some(line => !byLine.get(line.id)?.components.length)) return reject('b1_coverage');
  if (input.orderComponents.some(row => row.block === 'B1')) return reject('b1_grain');

  const components: EconomicComponent[] = [];
  const evidence: SourceLine[] = [];
  const processes = new Map<string, ProcessSource[]>();
  const unitsByProduct = new Map<string,string>();
  for (const line of [...input.lines].sort(byId)) {
    const unit = stockUnit(line.physicalUnit);
    const currentUnit = unitsByProduct.get(line.productId);
    if (currentUnit && currentUnit !== unit) return reject('b1_grain');
    unitsByProduct.set(line.productId,unit);
    const source = byLine.get(line.id)!;
    if (!text(source.physicalUnit) || stockUnit(source.physicalUnit) !== stockUnit(line.physicalUnit)) return reject('b1_grain');
    const ids = new Set<string>();
    const keys = new Set<string>();
    const processKeys = new Set<string>();
    for (const row of [...source.components].sort(byId)) {
      if (row.block !== 'B1' || row.effect !== 'COST' || row.incidence !== 'I-U' || row.unit !== 'un_fisica_produto_final'
        || !text(row.id) || !text(row.economicKey) || !scopedToLine(row,line)) return reject('b1_grain');
      if (ids.has(row.id) || keys.has(row.economicKey)) return reject('b1_duplicate');
      ids.add(row.id); keys.add(row.economicKey);
      const context: SourceLine = { lineId:line.id,productId:line.productId,variantId:line.variantId,physicalQuantity:line.physicalQuantity,physicalUnit:line.physicalUnit,componentId:row.id,economicKey:row.economicKey,sourceId:row.sourceId??null };
      evidence.push(context);
      if (row.subcategory === 'B1.3') {
        if (row.sourceEntity !== 'product_processes' || row.driver !== 'cost_per_unit'
          || !text(row.itemCode) || !text(row.sourceId)) return reject('b1_grain');
        const processKey = key('order-b1-process',line.productId,row.itemCode,stockUnit(line.physicalUnit));
        if (processKeys.has(processKey)) return reject('b1_duplicate');
        processKeys.add(processKey);
        const list = processes.get(processKey) ?? [];
        list.push({ context,row });
        processes.set(processKey,list);
      } else {
        const [scaled] = normalizeB1ForOrder([row],line.physicalQuantity);
        components.push({ ...scaled, id:key('order-b1-line',line.id,row.id),economicKey:key('order-b1-line',line.id,row.economicKey) });
      }
    }
  }

  for (const [processKey, sources] of processes) {
    // The product-level process reader applies the same process set to every
    // variant of the product. A missing line is incomplete evidence, not absence
    // of a cost. Keep an explicit pending component rather than undercounting.
    const first = sources[0].context;
    const expected = input.lines.filter(line => line.productId === first.productId
      && stockUnit(line.physicalUnit) === stockUnit(first.physicalUnit));
    const aggregate = processAggregate(processKey,sources);
    components.push(sources.length === expected.length ? aggregate : {
      ...aggregate,amount:null,knowledgeState:'UNKNOWN',costState:'APPLICABLE_VALUE_PENDING',
      numericNature:'FUTURE_UNDEFINED',notes:'Processo comum sem cobertura de todas as linhas do produto.',
    });
  }

  return {
    ready:true as const,
    identity: { orderId:input.orderId,orderRevision:input.orderRevision,version:ORDER_FORECAST_PREVIEW_VERSION,
      key:key('ope-order-forecast',input.orderId,input.orderRevision,ORDER_FORECAST_PREVIEW_VERSION) },
    b1Sources:evidence,
    snapshot:buildGeneralEconomicSnapshot({
      components:[...components,...[...input.orderComponents].sort(byId)],revenue:input.revenue,pendingBlocks:input.pendingBlocks,
    }),
  };
}
