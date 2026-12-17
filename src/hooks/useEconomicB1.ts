import { useEffect, useMemo, useState } from 'react';
import { resolveB1Evidence, type B1EvidenceBom, type B1EvidenceProcess } from '@/lib/economic-engine/b1Evidence';
import { supabase } from '@/integrations/supabase/client';
import { type B1LossMode } from '@/lib/economic-engine/b1';
import { composeEconomicResult } from '@/lib/economic-engine/composer';

const db = supabase as any;

type ProductRow = {
  id: string;
  name: string;
  is_manufactured: boolean;
  variation_mode: string;
};

type BomRow = B1EvidenceBom;
type ProcessRow = B1EvidenceProcess;

type PurchaseRow = {
  id: string;
  product_id: string;
  variant_id: string | null;
  unit_price: number;
  conversion_factor: number;
  stock_unit_label: string;
  order: { status: string; billing_status:string; billed_at:string|null; ordered_at: string | null; created_at: string } | null;
};

export function useEconomicB1(
  productId: string | null,
  variantId: string | null,
  lossMode: B1LossMode = 'unknown',
  effectiveAt?: string | null,
) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [product, setProduct] = useState<ProductRow | null>(null);
  const [bom, setBom] = useState<BomRow[]>([]);
  const [processes, setProcesses] = useState<ProcessRow[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);

  useEffect(() => {
    if (!productId) {
      setProduct(null);
      setBom([]);
      setProcesses([]);
      setPurchases([]);
      setError(null);
      return;
    }

    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setError(null);

      const [productResult, bomResult, processResult] = await Promise.all([
        db.from('products')
          .select('id,name,is_manufactured,variation_mode')
          .eq('id', productId)
          .single(),
        db.from('product_components')
          .select(`
            id,component_id,variant_id,product_variant_id,qty_per_unit,
            component:products!product_components_component_id_fkey(id,name,category,unit,cost),
            component_variant:product_variants!product_components_variant_id_fkey(id,variant_name,unit,cost_override)
          `)
          .eq('product_id', productId),
        db.from('product_processes')
          .select('id,process_id,cost_per_unit,is_active,process:processes(id,name)')
          .eq('product_id', productId)
          .eq('is_active', true),
      ]);

      if (cancelled) return;
      const firstError = productResult.error || bomResult.error || processResult.error;
      if (firstError) {
        setError(firstError.message || 'Não foi possível resolver o B1.');
        setLoading(false);
        return;
      }

      const loadedBom = (bomResult.data ?? []) as BomRow[];
      const componentIds = Array.from(new Set(loadedBom.map((line) => line.component_id)));

      let purchaseRows: PurchaseRow[] = [];
      if (componentIds.length > 0) {
        const purchaseResult = await db.from('purchase_order_items')
          .select(`
            id,product_id,variant_id,unit_price,conversion_factor,stock_unit_label,
            order:purchase_orders!purchase_order_items_purchase_order_id_fkey(status,billing_status,billed_at,ordered_at,created_at)
          `)
          .in('product_id', componentIds);

        if (cancelled) return;
        if (purchaseResult.error) {
          setError(purchaseResult.error.message || 'Não foi possível carregar compras do B1.');
          setLoading(false);
          return;
        }
        purchaseRows = (purchaseResult.data ?? []) as PurchaseRow[];
      }

      setProduct(productResult.data as ProductRow);
      setBom(loadedBom);
      setProcesses((processResult.data ?? []) as ProcessRow[]);
      setPurchases(purchaseRows);
      setLoading(false);
    };

    void load();
    return () => { cancelled = true; };
  }, [productId]);

  const result = useMemo(() => {
    if (!productId || !product) return null;

    if (!product.is_manufactured) {
      return {
        components: [],
        composition: composeEconomicResult({ components: [] }),
        operationalCfu: null,
        completeCfu: null,
        warning: 'G3 B1 está conectado inicialmente a produtos fabricados.',
      };
    }

    return resolveB1Evidence({ productId, variantId, bom, processes, purchases, cutoff: effectiveAt ? effectiveAt.slice(0,10)+'T23:59:59.999Z' : new Date().toISOString(), lossMode });
  }, [productId, variantId, product, bom, processes, purchases,effectiveAt,lossMode]);

  return { loading, error, product, result };
}
