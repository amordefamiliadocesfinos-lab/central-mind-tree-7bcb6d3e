import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { ResponsiveDialog } from '@/components/ui/responsive-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { supabase } from '@/integrations/supabase/client';
import { formatCurrency } from '@/lib/utils';
import { catalogCostCandidates, resolveCostReference, type ReferenceSource } from '@/lib/economic-engine/costReference';
import { acquisitionReference, massPackReference } from '@/lib/financial/industrialEvidence';
import { resolveB1Evidence, type B1EvidenceBom, type B1EvidenceProcess } from '@/lib/economic-engine/b1Evidence';
import { packConversionPendingLabel, type PackCatalog, type PackConversion } from '@/lib/economic-engine/b1PackConversion';
import { StockIdentityEvidence } from './StockIdentityEvidence';
import { AlfajorFlexibleSupplyPreview } from './AlfajorFlexibleSupplyPreview';
import { openPurchaseEvidence, pendingPurchaseQuantity, purchaseEvidenceDateState, type PurchaseEvidence } from '@/lib/economic-engine/purchaseEvidence';

const db = supabase as any;

type CostSource = ReferenceSource;

interface Props {
  productId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  inventoryContext?: boolean;
  variantId?: string | null;
}

interface ProductRow {
  id: string;
  name: string;
  price: number | null;
  cost: number | null;
  unit: string | null;
  is_purchased: boolean;
  is_manufactured: boolean;
  variation_mode: string;
}

interface VariantRow {
  id: string;
  variant_name: string;
  unit: string | null;
  cost_override: number | null;
  price_override: number | null;
}

type BomRow = B1EvidenceBom;

type PurchaseHistoryRow = PurchaseEvidence;

interface ComponentCostLine {
  key: string;
  name: string;
  qty: number;
  unitCost: number | null;
  totalCost: number | null;
  source: CostSource;
  sourceId: string | null;
  unit: string | null;
  conversion: PackConversion;
  purchaseNote?: string | null;
  productId: string;
  variantId: string | null;
}

interface IdentityCost {
  key: string;
  name: string;
  variantId: string | null;
  salePrice: number | null;
  storedCost: number | null;
  materials: number | null;
  processes: number;
  optionals: number;
  calculatedCost: number | null;
  isComplete: boolean;
  missingCount: number;
  grossProfit: number | null;
  grossMarginPct: number | null;
  markupPct: number | null;
  lines: ComponentCostLine[];
  directPurchaseSource: CostSource | null;
  directPurchaseSourceId?: string | null;
  directPurchaseNote?: string | null;
  referenceUnit?: string | null;
}

function numberOrNull(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function positiveOrNull(value: unknown) {
  const number = numberOrNull(value);
  return number !== null && number > 0 ? number : null;
}

function identityKey(productId: string, variantId: string | null) {
  return `${productId}:${variantId ?? 'simple'}`;
}

function sourceLabel(source: CostSource) {
  if (source === 'variant_override') return 'Referência cadastrada da variante';
  if (source === 'latest_purchase') return 'Compra recebida e faturada';
  if (source === 'product_cost') return 'Referência cadastral histórica';
  return 'Sem custo';
}

function formatReferenceCost(value: number | null, unit?: string | null) {
  if (value === null) return '—';
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 8 }) + (unit ? ` / ${unit}` : '');
}

function formatPercent(value: number | null) {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

export function ProductCostMarginIntelligenceDialog({ productId, open, onOpenChange, inventoryContext = false, variantId }: Props) {
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} title={inventoryContext ? "Estoque e referências de custo" : "Custos e margens"} className="sm:max-w-6xl" scrollable>
      <ProductCostMarginIntelligenceContent productId={productId} active={open} inventoryContext={inventoryContext} variantId={variantId} />
    </ResponsiveDialog>
  );
}

// Both product card and cost editor render this same read-only reference view.
export function ProductCostMarginIntelligenceContent({ productId, active, refreshToken = 0, inventoryContext = false, variantId }: { productId: string | null; active: boolean; refreshToken?: number; inventoryContext?: boolean; variantId?: string | null }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [product, setProduct] = useState<ProductRow | null>(null);
  const [variants, setVariants] = useState<VariantRow[]>([]);
  const [bom, setBom] = useState<BomRow[]>([]);
  const [purchaseHistory, setPurchaseHistory] = useState<PurchaseHistoryRow[]>([]);
  const [processes, setProcesses] = useState<B1EvidenceProcess[]>([]);
  const [packCatalog, setPackCatalog] = useState<PackCatalog | null>(null);
  const [optionalCount, setOptionalCount] = useState(0);
  const [optionalCost, setOptionalCost] = useState(0);

  useEffect(() => {
    if (!active || !productId) return;
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setError(null);

      const [productResult, variantResult, bomResult, processResult, optionalResult] = await Promise.all([
        db.from('products').select('id,name,price,cost,unit,is_purchased,is_manufactured,variation_mode').eq('id', productId).single(),
        db.from('product_variants').select('id,variant_name,unit,cost_override,price_override').eq('product_id', productId).eq('is_active', true),
        db.from('product_components').select(`
          id,
          qty_per_unit,
          product_variant_id,
          component_id,
          variant_id,
          component:products!product_components_component_id_fkey(id,name,category,cost,unit),
          component_variant:product_variants!product_components_variant_id_fkey(id,variant_name,cost_override,unit)
        `).eq('product_id', productId),
        db.from('product_processes').select('id,process_id,cost_per_unit,is_active,process:processes(id,name)').eq('product_id', productId).eq('is_active', true),
        db.from('product_optional_costs').select('cost_per_unit').eq('product_id', productId).eq('is_active', true),
      ]);

      if (cancelled) return;
      const firstError = productResult.error || variantResult.error || bomResult.error || processResult.error || optionalResult.error;
      if (firstError) {
        setError(firstError.message || 'Não foi possível carregar a composição de custos.');
        setLoading(false);
        return;
      }

      const loadedProduct = productResult.data as ProductRow;
      const loadedVariants = (variantResult.data ?? []) as VariantRow[];
      const loadedBom = (bomResult.data ?? []) as BomRow[];
      const componentIds = Array.from(new Set([productId, ...loadedBom.map(line => line.component_id)]));

      const historyResult = await db
        .from('purchase_order_items')
        .select(`
          id,product_id,variant_id,unit_price,conversion_factor,stock_unit_label,
          purchase_presentation_id,purchase_unit_label,ordered_purchase_qty,presentation_snapshot,
          order:purchase_orders!purchase_order_items_purchase_order_id_fkey(
            id,status,billing_status,billed_at,internal_purchase_number,ordered_at,expected_at,supplier_contact_id,
            supplier:contacts!purchase_orders_supplier_contact_id_fkey(name),
            receipts:purchase_receipts(status,items:purchase_receipt_items(purchase_order_item_id,received_purchase_qty)),
            conversion_receipts:purchase_receipts(id,status,confirmed_at,items:purchase_receipt_items(id,purchase_order_item_id,received_purchase_qty))
          )
        `)
        .in('product_id', componentIds);

      if (cancelled) return;
      // Cadastro existente para a conversão consultiva de caixa lacrada no B1; sem ele, vale a regra rigorosa.
      const bomComponentIds = componentIds;
      let catalog: PackCatalog | null = null;
      if (bomComponentIds.length > 0) {
        const [catalogVariants, catalogPresentations] = await Promise.all([
          db.from('product_variants').select('id,product_id,unit,is_active,attributes').in('product_id', bomComponentIds),
          db.from('purchase_presentations').select('id,product_id,variant_id,conversion_factor,stock_unit_label,purchase_unit_label,is_active').in('product_id', bomComponentIds),
        ]);
        if (cancelled) return;
        if (!catalogVariants.error && !catalogPresentations.error) {
          catalog = { variants: catalogVariants.data ?? [], presentations: catalogPresentations.data ?? [] };
        }
      }
      if (historyResult.error) {
        setError(historyResult.error.message || 'Não foi possível carregar o histórico de compras para os custos.');
        setLoading(false);
        return;
      }

      setProduct(loadedProduct);
      setVariants(loadedVariants);
      setBom(loadedBom);
      setPurchaseHistory((historyResult.data ?? []) as PurchaseHistoryRow[]);
      setProcesses((processResult.data ?? []) as B1EvidenceProcess[]);
      setPackCatalog(catalog);
      setOptionalCount((optionalResult.data ?? []).length);
      setOptionalCost((optionalResult.data ?? []).reduce((sum: number, row: any) => sum + (Number(row.cost_per_unit) || 0), 0));
      setLoading(false);
    };

    void load();
    return () => { cancelled = true; };
  }, [active, productId, refreshToken]);

  const identities = useMemo<IdentityCost[]>(() => {
    if (!product) return [];
    const cutoff = new Date().toISOString();

    const outputIdentities: Array<{ variantId: string | null; name: string; salePrice: number | null; storedCost: number | null }> =
      product.variation_mode === 'variacoes_fisicas' && variants.length
        ? variants.map(variant => ({
            variantId: variant.id,
            name: variant.variant_name,
            salePrice: positiveOrNull(variant.price_override) ?? positiveOrNull(product.price),
            storedCost: resolveCostReference(catalogCostCandidates({productId:product.id,variantId:variant.id,unit:variant.unit??product.unit,masterUnit:product.unit,masterCost:product.cost,variantCost:variant.cost_override})).unitCost,
          }))
        : [{
            variantId: null,
            name: product.name,
            salePrice: positiveOrNull(product.price),
            storedCost: resolveCostReference(catalogCostCandidates({productId:product.id,variantId:null,unit:product.unit,masterUnit:product.unit,masterCost:product.cost})).unitCost,
          }];

    return outputIdentities.filter(identity => variantId === undefined || identity.variantId === variantId).map(identity => {
      if (!product.is_manufactured) {
        const variant = identity.variantId ? variants.find(row => row.id === identity.variantId) : null;
        const unit = variant?.unit ?? product.unit;
        const direct = unit ? acquisitionReference(purchaseHistory, product.id, identity.variantId, unit, cutoff) : null;
        const mass = unit && packCatalog ? massPackReference(purchaseHistory,packCatalog.variants,product.id,identity.variantId,unit,cutoff) : null;
        const converted = mass && (!direct || Date.parse(mass.billedAt)>Date.parse(purchaseHistory.find(r=>r.id===direct.sourceId)?.order?.billed_at??'')) ? mass : null;
        const reference = converted ?? direct;
        const resolved = resolveCostReference({
          latestPurchase: reference ? {source:'latest_purchase',unitCost:reference.cost,sourceId:reference.sourceId} : null,
          ...catalogCostCandidates({productId:product.id,variantId:identity.variantId,unit,
            masterUnit:product.unit,masterCost:product.cost,variantCost:variant?.cost_override}),
        });
        const calculatedCost = resolved.unitCost;
        const source = resolved.source;
        const complete = calculatedCost !== null;
        const grossProfit = calculatedCost !== null && identity.salePrice !== null ? identity.salePrice - calculatedCost : null;
        return {
          key: identityKey(product.id, identity.variantId),
          name: identity.name,
          variantId: identity.variantId,
          salePrice: identity.salePrice,
          storedCost: identity.storedCost,
          materials: calculatedCost,
          processes: 0,
          optionals: 0,
          calculatedCost,
          isComplete: complete,
          missingCount: complete ? 0 : 1,
          grossProfit,
          grossMarginPct: grossProfit !== null && identity.salePrice ? (grossProfit / identity.salePrice) * 100 : null,
          markupPct: grossProfit !== null && calculatedCost !== null && calculatedCost > 0 ? (grossProfit / calculatedCost) * 100 : null,
          lines: [],
          directPurchaseSource: source,
          directPurchaseSourceId: source === 'latest_purchase' && !converted ? resolved.sourceId ?? null : null,
          directPurchaseNote: converted ? 'Referência ponderada do conteúdo nominal: R$ '+converted.amount+' / '+converted.grams+' g. Itens '+converted.sourceIds.join(', ')+'. Não é custo do lote consumido.' : null,
          referenceUnit: unit,
        };
      }

      // Same B1 calculation and evidence mapping as Shopee V2. No local total writer.
      const b1 = resolveB1Evidence({
        productId: product.id, variantId: identity.variantId, bom, processes, purchases: purchaseHistory, cutoff, packCatalog,
        lossMode: product.name.toLocaleLowerCase('pt-BR').includes('alfajor') ? 'provisional-zero-open' : 'unknown',
      });
      const summary = b1.composition.blocks.B1;
      const lines = b1.lines.map<ComponentCostLine>(({ line, resolved, component, counted, conversion }) => ({
        key: line.id,
        name: line.componentName + (line.componentVariantName ? ' · ' + line.componentVariantName : ''),
        qty: line.qtyPerUnit,
        unitCost: resolved.unitCost,
        totalCost: counted ? component?.amount ?? null : null,
        source: resolved.source,
        sourceId: resolved.source === 'latest_purchase' ? resolved.sourceId ?? null : null,
        unit: line.unit ?? null,
        conversion,
        purchaseNote: line.purchaseNote,
        productId: line.componentId,
        variantId: line.componentVariantId,
      }));
      const missingCount = summary.pendingComponentIds.length + summary.blockedComponentIds.length + optionalCount;
      const materials = b1.materials;
      const calculatedCost = b1.operationalCfu;
      const isComplete = summary.completeness === 'COMPLETE' && optionalCount === 0;
      const grossProfit = isComplete && identity.salePrice !== null ? identity.salePrice - calculatedCost : null;

      return {
        key: identityKey(product.id, identity.variantId),
        name: identity.name,
        variantId: identity.variantId,
        salePrice: identity.salePrice,
        storedCost: identity.storedCost,
        materials,
        processes: b1.processes,
        optionals: optionalCost,
        calculatedCost,
        isComplete,
        missingCount,
        grossProfit,
        grossMarginPct: grossProfit !== null && identity.salePrice ? (grossProfit / identity.salePrice) * 100 : null,
        markupPct: grossProfit !== null && calculatedCost > 0 ? (grossProfit / calculatedCost) * 100 : null,
        lines,
        directPurchaseSource: null,
        referenceUnit: variants.find(row => row.id === identity.variantId)?.unit ?? product.unit,
      };
    });
  }, [product, variants, bom, purchaseHistory, processes, packCatalog, optionalCost, optionalCount, variantId]);

  const cutoff = new Date().toISOString();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(cutoff));
  const evidenceById = new Map(purchaseHistory.map(row => [row.id, row]));

  return (
      <div className="space-y-4 p-1">
        {!loading && !error && product && <h3 className="font-semibold">{product.name}</h3>}
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            O custo de referência prioriza a compra recebida e faturada, com identidade, unidade e data compatíveis (mesma regra do Motor Econômico e do Financeiro). Na ausência de evidência, usa referência cadastrada compatível, identificada como tal. Para fabricados, utiliza o mesmo B1 do Motor Shopee V2: subtotal conhecido, com perdas e referências históricas pendentes. Opcionais cadastrados são exibidos separadamente até classificação econômica; não entram novamente no B1. Frete de compra ainda não é rateado. Não representa avaliação patrimonial nem custo realizado de um lote.
          </AlertDescription>
        </Alert>

        {loading ? (
          <div className="space-y-2">{[0, 1, 2].map(index => <Skeleton key={index} className="h-24 w-full" />)}</div>
        ) : error ? (
          <p className="py-6 text-center text-sm text-destructive">{error}</p>
        ) : identities.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Não há identidade física disponível para calcular custo.</p>
        ) : (
          <div className="space-y-4">
            {identities.map(identity => (
              <Card key={identity.key}>
                <CardContent className="space-y-4 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">{identity.name}</p>
                      <div className="mt-1 flex flex-wrap gap-2">
                        {identity.isComplete ? (
                          <Badge variant="secondary" className="gap-1"><CheckCircle2 className="h-3 w-3" />{identity.directPurchaseSource === 'product_cost' || identity.directPurchaseSource === 'variant_override' || identity.lines.some(line => line.source === 'product_cost' || line.source === 'variant_override') ? 'Com referências cadastrais' : 'Referências preenchidas'}</Badge>
                        ) : (
                          <Badge variant="destructive">Custo incompleto · {identity.missingCount} pendência(s)</Badge>
                        )}
                        {identity.directPurchaseSource && <Badge variant="outline">Fonte: {sourceLabel(identity.directPurchaseSource)}</Badge>}
                        {identity.directPurchaseSourceId && <PurchaseOrigin row={evidenceById.get(identity.directPurchaseSourceId)} />}{identity.directPurchaseNote && <p className="text-xs text-muted-foreground">{identity.directPurchaseNote}</p>}
                      </div>
                    </div>
                    <div className="text-right text-sm">
                      <p className="text-muted-foreground">Preço de venda</p>
                      <p className="font-semibold">{identity.salePrice !== null ? formatCurrency(identity.salePrice) : '—'}</p>
                    </div>
                  </div>

                  {inventoryContext && product && identity.referenceUnit && <StockIdentityEvidence productId={product.id} variantId={identity.variantId} unit={identity.referenceUnit} />}
                  <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    <Metric label="Materiais" value={formatReferenceCost(identity.materials, identity.referenceUnit)} />
                    <Metric label="Processos" value={formatCurrency(identity.processes)} />
                    <Metric label="Opcionais a classificar (fora do B1)" value={formatCurrency(identity.optionals)} />
                    <Metric label={identity.isComplete ? 'Custo referência' : 'Custo parcial'} value={formatReferenceCost(identity.calculatedCost, identity.referenceUnit)} />
                    <Metric label="Margem bruta" value={formatPercent(identity.grossMarginPct)} muted={!identity.isComplete} />
                    <Metric label="Lucro bruto/un" value={identity.grossProfit !== null ? formatCurrency(identity.grossProfit) : '—'} muted={!identity.isComplete} />
                  </div>

                  <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
                    <span>Referência gravada no cadastro: {formatReferenceCost(identity.storedCost, identity.referenceUnit)}</span>
                    <span>Markup: {formatPercent(identity.markupPct)}</span>
                    <span>{identity.isComplete ? 'Margem calculável com a base atual.' : 'Margem não exibida porque a base de custo está incompleta.'}</span>
                  </div>

                  {product?.is_purchased && identity.referenceUnit && (
                    <OpenPurchaseReferences rows={openPurchaseEvidence(purchaseHistory, product.id, identity.variantId, identity.referenceUnit, cutoff)} today={today} />
                  )}

                  {identity.lines.length > 0 && (
                    <div className="overflow-x-auto rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Componente</TableHead>
                            <TableHead className="text-right">Qtd/un</TableHead>
                            <TableHead className="text-right">Custo unitário</TableHead>
                            <TableHead className="text-right">Custo no produto</TableHead>
                            <TableHead>Fonte</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {identity.lines.map(line => (
                            <TableRow key={line.key}>
                              <TableCell>{line.name}</TableCell>
                              <TableCell className="text-right font-mono">{line.qty.toLocaleString('pt-BR', { maximumFractionDigits: 6 })}</TableCell>
                              <TableCell className="text-right font-mono">{formatReferenceCost(line.unitCost, line.unit)}</TableCell>
                              <TableCell className="text-right font-mono">{line.totalCost !== null ? formatCurrency(line.totalCost) : '—'}</TableCell>
                              <TableCell><Badge variant={line.source === 'missing' ? 'destructive' : 'outline'}>{line.conversion.state === 'converted' && line.source === 'latest_purchase' ? 'Estimativa por caixa lacrada' : sourceLabel(line.source)}</Badge>{line.sourceId && <PurchaseOrigin row={evidenceById.get(line.sourceId)} />}{line.purchaseNote && line.conversion.state!=='converted' && <p className="text-xs text-muted-foreground">{line.purchaseNote}</p>}{line.conversion.state === 'converted' && line.source === 'latest_purchase' && <p className="mt-1 text-xs text-muted-foreground">Conversão para custo padrão: caixa lacrada {formatReferenceCost(line.conversion.packCost, line.conversion.packUnit)} ÷ {line.conversion.unitsPerPack.toLocaleString('pt-BR')} {line.unit}. Não converte estoque nem consumo real.</p>}{line.conversion.state === 'pending' && <p className="mt-1 text-xs text-amber-600">Conversão de caixa pendente: {packConversionPendingLabel(line.conversion.reason)}. Mantida a referência anterior.</p>}{line.unit && openPurchaseEvidence(purchaseHistory, line.productId, line.variantId, line.unit, cutoff).length > 0 && <details className="mt-2"><summary className="cursor-pointer text-xs">Reposição negociada</summary><OpenPurchaseReferences rows={openPurchaseEvidence(purchaseHistory, line.productId, line.variantId, line.unit, cutoff)} today={today} /></details>}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {product?.is_manufactured && productId && <AlfajorFlexibleSupplyPreview productId={productId} />}

        <p className="text-xs text-muted-foreground">
          Esta visão é analítica e não sobrescreve automaticamente products.cost. Para fabricados, o subtotal B1 não é custo realizado de lote. B2–B9 não estão incluídos nesta visão. Margem não é resultado líquido do pedido.
        </p>
      </div>
  );
}

function PurchaseOrigin({ row }: { row: PurchaseEvidence | undefined }) {
  if (!row?.order) return <span className="text-xs text-muted-foreground">Origem não disponível</span>;
  const order = row.order;
  return (
    <div className="text-xs text-muted-foreground space-y-0.5">
      <p>{order.internal_purchase_number} · {order.supplier?.name ?? 'Fornecedor não disponível'}</p>
      <p>{row.presentation_snapshot?.name ?? row.purchase_unit_label}{row.presentation_snapshot?.is_approximate ? ' (aprox.)' : ''} · {formatReferenceCost(Number(row.unit_price), row.purchase_unit_label)}</p>
      {order.billed_at && order.status === 'recebido' && <p>Faturamento: {new Date(order.billed_at).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</p>}
    </div>
  );
}

function OpenPurchaseReferences({ rows, today }: { rows: PurchaseEvidence[]; today: string }) {
  return (
    <section className="rounded-md border p-3 space-y-2">
      <h4 className="text-sm font-semibold">Reposição negociada · pedidos em aberto</h4>
      <p className="text-xs text-muted-foreground">Valores registrados em Compras, sem frete. Não são custo de aquisição realizada, cotação futura nem quantidade disponível. A previsão pode estar vencida ou não informada.</p>
      {rows.length === 0 ? <p className="text-xs text-muted-foreground">Sem pedido aberto com preço e apresentação compatíveis.</p> : rows.map(row => {
        const order = row.order!;
        const state = purchaseEvidenceDateState(order.expected_at, today);
        const pending = pendingPurchaseQuantity(row);
        return (
          <div key={row.id} className="border-t pt-2 text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <p className="font-medium">{formatReferenceCost(Number(row.unit_price) / Number(row.conversion_factor), row.stock_unit_label)}{row.presentation_snapshot?.is_approximate ? ' (aprox.)' : ''}</p>
              <Badge variant="outline">{order.status === 'confirmado' ? 'Confirmado' : order.status === 'em_transito' ? 'Em trânsito' : 'Parcialmente recebido'}</Badge>
            </div>
            <PurchaseOrigin row={row} />
            <p className="text-xs text-muted-foreground">Pedido: {Number(row.ordered_purchase_qty).toLocaleString('pt-BR')} {row.purchase_unit_label} · {pending === null ? 'Saldo a receber não verificável' : pending === 0 ? 'Linha integralmente recebida' : 'A receber: ' + pending.toLocaleString('pt-BR', { maximumFractionDigits: 10 }) + ' ' + row.purchase_unit_label}</p>
            <p className="text-xs text-muted-foreground">Pedido: {order.ordered_at ? new Date(order.ordered_at).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : 'data não informada'} · {state === 'sem_previsao' ? 'Sem previsão de entrega' : (state === 'previsao_vencida' ? 'Previsão vencida: ' : 'Previsão registrada: ') + order.expected_at?.split('-').reverse().join('/')}</p>
          </div>
        );
      })}
    </section>
  );
}

function Metric({ label, value, muted = false }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="rounded-md border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={muted ? 'mt-1 font-semibold text-muted-foreground' : 'mt-1 font-semibold'}>{value}</p>
    </div>
  );
}
