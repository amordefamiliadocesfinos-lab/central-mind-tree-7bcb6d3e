import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

const db = supabase as any;
export type SelectedMaterial = { bom_component_id: string; product_id: string; variant_id: string | null; quantity: number };
type BomLine = { id: string; component_id: string; variant_id: string | null; qty_per_unit: number; group_id: string | null; unit: string };
type Option = { product_id: string; variant_id: string | null; name: string; unit: string };

export function ProductionFlexibleMaterials({
  productId, variantId, outputQuantity, onChange,
}: { productId: string; variantId: string | null; outputQuantity: number; onChange: (value: SelectedMaterial[] | null) => void }) {
  const [lines, setLines] = useState<BomLine[]>([]);
  const [options, setOptions] = useState<Record<string, Option[]>>({});
  const [standardNames, setStandardNames] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<SelectedMaterial[]>([]);
  const [error, setError] = useState('');
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let active = true;
    setEnabled(false); setSelected([]); setLines([]); setStandardNames({}); onChange(null);
    void (async () => {
      const bomQuery = db.from('product_components').select('id,component_id,variant_id,qty_per_unit').eq('product_id', productId);
      const [bom, links] = await Promise.all([
        variantId ? bomQuery.eq('product_variant_id', variantId) : bomQuery.is('product_variant_id', null),
        db.from('bom_supply_group_links').select('bom_component_id,supply_group_id'),
      ]);
      if (bom.error || links.error) throw Error(bom.error?.message || links.error?.message);
      const rows: BomLine[] = (bom.data ?? []).map((x: any) => ({
        ...x, group_id: links.data?.find((l: any) => l.bom_component_id === x.id)?.supply_group_id ?? null,
        unit: '',
      }));
      // Nome canônico da matéria-prima padrão: nunca exibir UUID como rótulo operacional.
      const standardProductIds = [...new Set(rows.map(row => row.component_id))];
      const standardVariantIds = [...new Set(rows.map(row => row.variant_id).filter(Boolean))] as string[];
      const [standardProducts, standardVariants] = await Promise.all([
        standardProductIds.length
          ? db.from('products').select('id,name').in('id', standardProductIds)
          : Promise.resolve({ data: [], error: null }),
        standardVariantIds.length
          ? db.from('product_variants').select('id,product_id,variant_name').in('id', standardVariantIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (standardProducts.error || standardVariants.error) {
        throw Error(standardProducts.error?.message || standardVariants.error?.message);
      }
      const labels: Record<string, string> = {};
      for (const row of rows) {
        const product = standardProducts.data?.find((item: any) => item.id === row.component_id);
        const variant = row.variant_id
          ? standardVariants.data?.find((item: any) => item.id === row.variant_id && item.product_id === row.component_id)
          : null;
        labels[row.id] = product
          ? product.name + (variant ? ' · ' + variant.variant_name : '')
          : 'Matéria-prima padrão cadastrada';
      }
      const groups = [...new Set(rows.map(x => x.group_id).filter(Boolean))] as string[];
      const next: Record<string, Option[]> = {};
      for (const id of groups) {
        const { data: groupLinks, error: groupError } = await db.from('supply_group_product_links')
          .select('product_id,variant_id').eq('supply_group_id', id).eq('is_active', true);
        if (groupError) throw Error(groupError.message);
        const ids: string[] = [...new Set<string>((groupLinks ?? []).map((x: any) => String(x.product_id)))];
        if (!ids.length) continue;
        const { data: products, error: productsError } = await db.from('products')
          .select('id,name,unit,is_active').in('id', ids);
        if (productsError) throw Error(productsError.message);
        const variantIds: string[] = (groupLinks ?? []).filter((x: any) => x.variant_id).map((x: any) => String(x.variant_id));
        const variants = variantIds.length
          ? await db.from('product_variants').select('id,product_id,variant_name,unit,is_active').in('id', variantIds)
          : { data: [], error: null };
        if (variants.error) throw Error(variants.error.message);
        next[id] = (groupLinks ?? []).flatMap((link: any) => {
          const product = products?.find((item: any) => item.id === link.product_id && item.is_active);
          const variant = link.variant_id ? variants.data?.find((item: any) => item.id === link.variant_id && item.product_id === product?.id && item.is_active) : null;
          if (!product || (link.variant_id && !variant)) return [];
          return [{ product_id: product.id, variant_id: variant?.id ?? null, name: product.name + (variant ? ' · ' + variant.variant_name : ''), unit: variant?.unit ?? product.unit }];
        });
      }
      if (!active) return;
      setLines(rows); setOptions(next); setStandardNames(labels); setError('');
    })().catch(e => { if (active) setError(e instanceof Error ? e.message : 'Erro ao consultar BOM'); });
    return () => { active = false; };
  }, [productId, variantId]);
  const publish = (value: SelectedMaterial[]) => { setSelected(value); onChange(value); };
  const activate = () => {
    const value = lines.map(line => ({
      bom_component_id: line.id, product_id: line.component_id, variant_id: line.variant_id,
      quantity: Number(line.qty_per_unit) * outputQuantity,
    }));
    setEnabled(true); publish(value);
  };
  const update = (index: number, patch: Partial<SelectedMaterial>) =>
    publish(selected.map((x, i) => i === index ? { ...x, ...patch } : x));
  const split = (index: number) => {
    const row = selected[index], line = lines.find(l => l.id === row.bom_component_id);
    if (!line?.group_id) return;
    const alternative = (options[line.group_id] ?? []).find(option =>
      !selected.some(existing => existing.bom_component_id === row.bom_component_id &&
        existing.product_id === option.product_id && existing.variant_id === option.variant_id));
    if (!alternative) { setError('Cadastre outra matéria-prima distinta no grupo antes de dividir o consumo.'); return; }
    setError('');
    publish([...selected, { ...row, product_id: alternative.product_id, variant_id: alternative.variant_id, quantity: 0 }]);
  };
  return <section className="rounded-xl border p-3 text-left space-y-3">
    <h3 className="font-semibold">Composição real de matérias-primas</h3>
    {error && <p className="text-sm text-destructive">{error}</p>}
    {!enabled ? <Button type="button" variant="outline" onClick={activate} disabled={!lines.length || !!error}>
      Personalizar consumo desta fabricação
    </Button> : <>
      <p className="text-xs text-muted-foreground">Edite a quantidade total consumida e selecione as alternativas cadastradas no grupo. A receita padrão não será modificada.</p>
      {selected.map((row, index) => {
        const line = lines.find(x => x.id === row.bom_component_id);
        const choices = line?.group_id ? options[line.group_id] ?? [] : [];
        return <div key={index} className="space-y-2 rounded border p-2">
          <select aria-label="Matéria-prima" className="w-full rounded border bg-background p-2" value={row.product_id + ':' + (row.variant_id ?? '')}
            onChange={e => { const choice = choices.find(x => x.product_id + ':' + (x.variant_id ?? '') === e.target.value); if (choice) {
              const duplicated = selected.some((other, otherIndex) => otherIndex !== index &&
                other.bom_component_id === row.bom_component_id && other.product_id === choice.product_id &&
                other.variant_id === choice.variant_id);
              if (duplicated) { setError('Esta matéria-prima já está alocada nesta linha.'); return; }
              setError('');
              update(index, { product_id: choice.product_id, variant_id: choice.variant_id });
            } }}>
            <option value={(line?.component_id ?? '') + ':' + (line?.variant_id ?? '')}>Receita padrão · {standardNames[row.bom_component_id] ?? 'Matéria-prima cadastrada'}</option>
            {choices.filter(x => x.product_id !== line?.component_id || x.variant_id !== line?.variant_id).map(x => <option key={x.product_id + ':' + (x.variant_id ?? '')} value={x.product_id + ':' + (x.variant_id ?? '')}>{x.name}</option>)}
          </select>
          <Input type="number" min={0} step="any" aria-label="Quantidade consumida" value={row.quantity}
            onChange={e => update(index, { quantity: Number(e.target.value) })} />
          {line?.group_id && <Button type="button" size="sm" variant="outline" onClick={() => split(index)}>Adicionar outra marca</Button>}
          {selected.filter(x => x.bom_component_id === row.bom_component_id).length > 1 &&
            <Button type="button" size="sm" variant="ghost" onClick={() => publish(selected.filter((_, i) => i !== index))}>Remover esta parcela</Button>}
        </div>;
      })}
      <Button type="button" variant="ghost" onClick={() => { setEnabled(false); onChange(null); }}>Usar receita padrão</Button>
    </>}
  </section>;
}
