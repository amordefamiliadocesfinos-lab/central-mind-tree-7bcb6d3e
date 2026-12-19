import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { acquisitionReference, type Acquisition } from '@/lib/financial/industrialEvidence';
import { planFlexibleSupply, type FlexibleSupplyOption } from '@/lib/economic-engine/flexibleSupply';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

const ALFAJOR = '62cf9f63-be04-4261-ad11-569028dd1125';
const IVOTI = 'd913f0f2-4893-4985-9976-fcd9119a57b1';
const AUREA = '22669320-7e45-401f-aaa0-79522490ff23';
const labels: Record<string, string> = { [IVOTI]: 'Ivoti', [AUREA]: 'Áurea' };
const db = supabase as any;
const currency = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 4, maximumFractionDigits: 4 });
const parseAmount = (s: string) => Number(s.replace(',', '.'));

type Row = { id: string; product_id: string; variant_id: string | null; unit_price: number; conversion_factor: number; stock_unit_label: string; order: { status: string; billing_status: string; billed_at: string | null } };

/**
 * Simulador de custo consultivo, sem gravação, sem baixa e sem substituir a BOM.
 * Alternativas são as duas identidades explicitamente aprovadas para este piloto.
 * Saldo é apresentado como não verificado quando a consulta falha; não inventar lote/validade.
 */
export function AlfajorFlexibleSupplyPreview({ productId }: { productId: string }) {
  const [quantity, setQuantity] = useState('100');
  const [grams, setGrams] = useState('22');
  const [manual, setManual] = useState(false);
  const [ivoti, setIvoti] = useState('0');
  const [aurea, setAurea] = useState('0');
  const [options, setOptions] = useState<FlexibleSupplyOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (productId !== ALFAJOR) return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      const [purchases, stock] = await Promise.all([
        db.from('purchase_order_items').select('id,product_id,variant_id,unit_price,conversion_factor,stock_unit_label,presentation_snapshot,order:purchase_orders!purchase_order_items_purchase_order_id_fkey(status,billing_status,billed_at)').in('product_id', [IVOTI, AUREA]),
        db.from('inventory').select('product_id,variant_id,quantity').in('product_id', [IVOTI, AUREA]),
      ]);
      if (cancelled) return;
      if (purchases.error) {
        setError('Não foi possível consultar compras dos recheios: ' + purchases.error.message);
        setLoading(false);
        return;
      }
      const cutoff = new Date().toISOString();
      const purchasesData = (purchases.data ?? []) as Row[];
      const result = [IVOTI, AUREA].map((id): FlexibleSupplyOption => {
        const rows = stock.error ? [] : (stock.data ?? []).filter((r: {product_id: string}) => r.product_id === id);
        // Não agregar variantes diferentes como se fossem uma identidade simples.
        const simpleRows = rows.filter((r: {variant_id: string | null}) => r.variant_id === null);
        const availableQuantity = stock.error ? null : simpleRows.reduce((sum: number, r: {quantity: number}) => sum + Number(r.quantity), 0);
        const ref = acquisitionReference(purchasesData as unknown as Acquisition[], id, null, 'g', cutoff);
        return { productId: id, variantId: null, unit: 'g', availableQuantity,
          referenceUnitCost: ref?.cost ?? null, referenceSourceId: ref?.sourceId ?? null };
      });
      setOptions(result);
      setError(stock.error ? 'Saldo indisponível: simulação manual permitida, sem validar estoque.' : null);
      setLoading(false);
    };
    void load();
    return () => { cancelled = true; };
  }, [productId]);

  const calculation = useMemo(() => {
    const qty = parseAmount(quantity), perUnit = parseAmount(grams);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(perUnit) || perUnit <= 0) return null;
    try {
      return planFlexibleSupply({
        quantityPerUnit: perUnit, outputQuantity: qty, unit: 'g',
        asOf: new Date().toISOString(), options,
        ...(manual ? { manualAllocations: [
          { productId: IVOTI, variantId: null, quantity: parseAmount(ivoti) },
          { productId: AUREA, variantId: null, quantity: parseAmount(aurea) },
        ].filter(item => item.quantity !== 0) } : {}),
      });
    } catch { return null; }
  }, [quantity, grams, options, manual, ivoti, aurea]);

  if (productId !== ALFAJOR) return null;
  return (
    <Card>
      <CardContent className="space-y-3 pt-5">
        <div className="font-semibold">Simulador de recheio flexível — Alfajor (somente consulta)</div>
        <p className="text-sm text-muted-foreground">A receita padrão permanece em 22 g de Ivoti. Ajuste a gramagem operacional, escolha Ivoti, Áurea ou misture. Não grava consumo nem altera estoque ou BOM.</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm">Alfajores simulados<Input type="number" min="1" step="1" value={quantity} onChange={e => setQuantity(e.target.value)} /></label>
          <label className="text-sm">Gramas por Alfajor<Input type="number" min="0.01" step="0.1" value={grams} onChange={e => setGrams(e.target.value)} /></label>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant={!manual ? 'default' : 'outline'} onClick={() => setManual(false)}>Sugestão por saldo</Button>
          <Button type="button" size="sm" variant={manual ? 'default' : 'outline'} onClick={() => setManual(true)}>Escolher mistura</Button>
        </div>
        {manual && <div className="grid grid-cols-2 gap-3">
          <label className="text-sm">Ivoti (g)<Input type="number" min="0" step="1" value={ivoti} onChange={e => setIvoti(e.target.value)} /></label>
          <label className="text-sm">Áurea (g)<Input type="number" min="0" step="1" value={aurea} onChange={e => setAurea(e.target.value)} /></label>
        </div>}
        {loading ? <p className="text-sm">Consultando compras e saldos...</p> : <>
          {error && <p className="text-sm text-amber-700">{error}</p>}
          {calculation ? <>
            <p className="text-sm">Necessário: {calculation.requiredQuantity.toLocaleString('pt-BR')} g · Não alocado: {calculation.unallocatedQuantity.toLocaleString('pt-BR')} g</p>
            {calculation.allocations.map(a => <p key={a.productId} className="text-sm">{labels[a.productId]}: {a.quantity.toLocaleString('pt-BR')} g · {a.referenceCost === null ? 'custo não comprovado' : currency(a.referenceCost)} {a.referenceSourceId ? '· compra identificada' : ''}</p>)}
            <p className="font-semibold">Custo estimado do recheio: {calculation.estimatedCost === null ? 'indisponível' : currency(calculation.estimatedCost)}</p>
            {calculation.warnings.map((w, i) => <p key={i} className="text-sm text-amber-700">{w}</p>)}
          </> : <p className="text-sm text-amber-700">Confira as quantidades informadas.</p>}
          <p className="text-xs text-muted-foreground">Referência de última compra, não custo realizado de lote. Sem validade por lote comprovada, não há ordenação FEFO; sugestão usa apenas saldo informado e desempate técnico.</p>
        </>}
      </CardContent>
    </Card>
  );
}
