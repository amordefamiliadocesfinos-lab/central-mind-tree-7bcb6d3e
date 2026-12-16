import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { GLUCODRY_PRODUCT_ID, CHOCOLATE_BASE_PRODUCT_ID, AMENDOIM_TORRADO_PRODUCT_ID } from '@/lib/orders/commercialOrderItem';
import { TRUFA_PACK_MASTER_ID } from '@/lib/orders/trufaSealedP100';
import { PHYSICAL_STATES } from './FourSealedStockManager';
import { MALTODExTRINA_PRODUCT_ID } from './MaltodextrinaSealedStockManager';

const db = supabase as any;
type Position = { location: string; state: string; quantity: number; unit: string };
type ReadState = { key: string; rows: Position[]; errors: string[]; empty: string[]; loading: boolean };
const formatQuantity = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 6 });

// Read-only projection of the existing physical ledgers. No conversion, pooling,
// reservation inference or patrimonial multiplication is performed here.
export function StockIdentityEvidence({ productId, variantId, unit }: { productId: string; variantId: string | null; unit: string }) {
  const key = productId + ':' + (variantId ?? 'base') + ':' + unit;
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<ReadState>({ key: '', rows: [], errors: [], empty: [], loading: true });

  useEffect(() => {
    let cancelled = false;
    let generation = 0;
    const load = async () => {
      const attempt = ++generation;
      setResult({ key, rows: [], errors: [], empty: [], loading: true });
      const rows: Position[] = [];
      const errors: string[] = [];
      const empty: string[] = [];
      const read = async (label: string, query: PromiseLike<any>, project: (row: any) => Position) => {
        try {
          const { data, error } = await query;
          if (error || !Array.isArray(data)) throw error ?? Error('Resposta sem dados');
          if (data.length === 0) empty.push(label);
          for (const row of data) {
            const position = project(row);
            if (!Number.isFinite(position.quantity)) throw Error('Quantidade inválida');
            rows.push(position);
          }
        } catch {
          errors.push(label);
        }
      };
      const locationName = (row: any) => row.location?.name ?? 'Local não identificado';
      let physical = db.from('inventory').select('location,quantity').eq('product_id', productId);
      physical = variantId ? physical.eq('variant_id', variantId) : physical.is('variant_id', null);
      const tasks = [read('saldo da identidade', physical, row => ({ location: row.location ?? 'Local não identificado', state: 'Saldo na unidade física da identidade', quantity: row.quantity == null ? NaN : Number(row.quantity), unit }))];

      const sealed = (table: string, column: string, state: string, sealedUnit: string, filterVariant: boolean) => {
        let query = db.from(table).select(column + ',location:storage_locations(name)');
        if (filterVariant) query = query.eq('variant_id', variantId);
        tasks.push(read(state, query, row => ({ location: locationName(row), state, quantity: row[column] == null ? NaN : Number(row[column]), unit: sealedUnit })));
      };
      if (productId === GLUCODRY_PRODUCT_ID && !variantId) sealed('glucodry_sealed_stock', 'sacks', 'Glucodry — original lacrado 25 kg', 'saco', false);
      if (productId === MALTODExTRINA_PRODUCT_ID && !variantId) sealed('maltodextrina_sealed_stock', 'sacks', 'Maltodextrina — original lacrado 25 kg', 'saco', false);
      if (productId === AMENDOIM_TORRADO_PRODUCT_ID && !variantId) sealed('amendoim_sealed_stock', 'sacks', 'Amendoim — original lacrado 24 kg', 'saco', false);
      if (productId === CHOCOLATE_BASE_PRODUCT_ID && variantId) sealed('chocolate_sealed_stock', 'sacks', 'Chocolate — original lacrado CB3 (20 kg)', 'saco', true);
      if (productId === TRUFA_PACK_MASTER_ID && variantId) sealed('trufa_pack_sealed_stock', 'packs', 'Embalagens — P100 lacrado', 'pacote de 100', true);
      if (!variantId && PHYSICAL_STATES.some(item => item.productId === productId)) {
        tasks.push(read('estados originais P2', db.from('p2_four_sealed_stock').select('physical_state,units,location:storage_locations(name)').eq('product_id', productId), row => ({
          location: locationName(row),
          state: PHYSICAL_STATES.find(item => item.productId === productId && item.state === row.physical_state)?.label ?? row.physical_state,
          quantity: row.units == null ? NaN : Number(row.units),
          unit: 'un. do estado',
        })));
      }
      await Promise.all(tasks);
      if (!cancelled && attempt === generation) setResult({ key, rows: rows.sort((a,b) => a.state.localeCompare(b.state) || a.location.localeCompare(b.location)), errors, empty, loading: false });
    };
    void load();
    const changed = () => void load();
    window.addEventListener('inventory:changed', changed);
    return () => { cancelled = true; window.removeEventListener('inventory:changed', changed); };
  }, [key, productId, variantId, unit, refresh]);

  const current = result.key === key ? result : null;
  return (
    <section className="rounded-md border p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">Estoque físico registrado · por local e estado</h4>
        <Button type="button" variant="outline" size="sm" onClick={() => setRefresh(x => x + 1)}>Consultar saldos</Button>
      </div>
      <p className="text-xs text-muted-foreground">Saldos das fontes físicas existentes, sem somar estados diferentes. Não representam disponibilidade líquida para venda ou avaliação patrimonial.</p>
      {!current || current.loading ? <p className="text-sm text-muted-foreground">Consultando fontes de estoque…</p> : <>
        {current.errors.length > 0 && <p role="alert" className="text-sm text-destructive">Consulta incompleta: {current.errors.join(', ')}. Não considerar ausência como zero.</p>}
        {current.empty.map(label => <p key={label} className="text-xs text-muted-foreground">{label}: nenhuma posição registrada.</p>)}
        {current.rows.map((row, index) => (
          <div key={row.state + ':' + row.location + ':' + index} className="flex flex-wrap justify-between gap-2 border-t pt-2 text-sm">
            <div><p>{row.state}</p><p className="text-xs text-muted-foreground">{row.location}</p></div>
            <strong>{formatQuantity(row.quantity)} {row.unit}</strong>
          </div>
        ))}
      </>}
    </section>
  );
}
