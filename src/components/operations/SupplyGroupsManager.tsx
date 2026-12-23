import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { validateSupplyGroupLink, type SupplyGroup, type SupplyProduct } from '@/lib/operations/canonicalSupplyGroups';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';

const db = supabase as any;
type VariantRow = { id: string; product_id: string; variant_name: string; unit: string | null; is_active: boolean };
type LinkRow = { id: string; supply_group_id: string; product_id: string; variant_id: string | null; is_active: boolean };
/**
 * Cadastro canônico de grupos de insumos. Sem marcas ou IDs fixos no código.
 * Reutiliza autenticação e permissões já existentes; sem novos gates.
 */
export function SupplyGroupsManager() {
  const [groups, setGroups] = useState<SupplyGroup[]>([]);
  const [products, setProducts] = useState<SupplyProduct[]>([]);
  const [variants, setVariants] = useState<VariantRow[]>([]);
  const [variantId, setVariantId] = useState('');
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [selected, setSelected] = useState('');
  const [productId, setProductId] = useState('');
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('g');
  const [rename, setRename] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const refresh = useCallback(async () => {
    const [g, p, l, v] = await Promise.all([
      db.from('supply_groups').select('id,name,comparison_unit,is_active').order('name'),
      db.from('products').select('id,name,unit,category,is_active,deleted_at,variation_mode').eq('is_active', true).is('deleted_at', null).order('name'),
      db.from('supply_group_product_links').select('id,supply_group_id,product_id,variant_id,is_active'),
      db.from('product_variants').select('id,product_id,variant_name,unit,is_active').eq('is_active', true),
    ]);
    if (g.error || p.error || l.error || v.error) throw Error(g.error?.message || p.error?.message || l.error?.message || v.error?.message);
    setGroups(g.data ?? []); setProducts(p.data ?? []); setLinks(l.data ?? []); setVariants(v.data ?? []);
  }, []);
  useEffect(() => { void refresh().catch(e => setMessage(e.message)); }, [refresh]);
  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setMessage('');
    try { await fn(); await refresh(); setMessage('Alteração salva no cadastro canônico.'); }
    catch (e) { setMessage(e instanceof Error ? e.message : 'Falha ao salvar'); }
    finally { setBusy(false); }
  };
  const group = groups.find(g => g.id === selected);
  const addGroup = () => act(async () => {
    const label = name.trim(), normalizedUnit = unit.trim();
    if (!label || !normalizedUnit) throw Error('Informe nome e unidade.');
    if (groups.some(g => g.name.toLocaleLowerCase('pt-BR') === label.toLocaleLowerCase('pt-BR'))) throw Error('Grupo com esse nome já cadastrado.');
    const { error } = await db.from('supply_groups').insert({ name: label, comparison_unit: normalizedUnit, is_active: true });
    if (error) throw Error(error.message);
    setName('');
  });
  const toggleGroup = (g: SupplyGroup) => act(async () => {
    const { error } = await db.from('supply_groups').update({ is_active: !g.is_active }).eq('id', g.id);
    if (error) throw Error(error.message);
  });
  const addLink = () => act(async () => {
    if (!group) throw Error('Selecione um grupo.');
    const product = products.find(p => p.id === productId);
    if (!product) throw Error('Selecione uma matéria-prima.');
    const variant = variantId ? variants.find(v => v.id === variantId && v.product_id === product.id) : null;
    if (variantId && !variant) throw Error('Variante indisponível para o produto.');
    const invalid = validateSupplyGroupLink({ group, product, variant });
    if (invalid) throw Error(invalid);
    const existing = links.find(l => l.supply_group_id === group.id && l.product_id === product.id && l.variant_id === (variant?.id ?? null));
    if (existing) {
      if (existing.is_active) throw Error('Produto já vinculado.');
      const { error } = await db.from('supply_group_product_links').update({ is_active: true }).eq('id', existing.id);
      if (error) throw Error(error.message);
    } else {
      const { error } = await db.from('supply_group_product_links').insert({
        supply_group_id: group.id, product_id: product.id, variant_id: variant?.id ?? null, is_active: true,
      });
      if (error) throw Error(error.message);
    }
    setProductId(''); setVariantId('');
  });
  const toggleLink = (link: LinkRow) => act(async () => {
    const { error } = await db.from('supply_group_product_links').update({ is_active: !link.is_active }).eq('id', link.id);
    if (error) throw Error(error.message);
  });
  return <Card><CardContent className="space-y-4 pt-5">
    <div><h3 className="font-semibold">Grupos canônicos de matérias-primas</h3>
      <p className="text-xs text-muted-foreground">Cada grupo funcional reúne identidades físicas realmente equivalentes (ex.: marcas de leite condensado). As linhas de receita herdam automaticamente um grupo elegível único. Famílias comerciais, categorias e nomes não autorizam substituições.</p></div>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_100px_auto]">
      <Input aria-label="Nome do grupo" placeholder="Ex.: Recheios de doce de leite" value={name} onChange={e => setName(e.target.value)} />
      <Input aria-label="Unidade do grupo" placeholder="Unidade" value={unit} onChange={e => setUnit(e.target.value)} />
      <Button type="button" disabled={busy} onClick={addGroup}>Criar grupo</Button>
    </div>
    <div className="space-y-2">{groups.map(g => <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2">
      <span className="text-sm">{g.name} · {g.comparison_unit} {g.is_active ? '' : '(inativo)'}</span>
      <div className="flex gap-2"><Button type="button" size="sm" variant="outline" onClick={() => {setSelected(g.id);setRename(g.name);}}>Gerenciar</Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => toggleGroup(g)}>{g.is_active ? 'Desativar' : 'Reativar'}</Button></div>
    </div>)}</div>
    {group && <section className="space-y-3 rounded border p-3">
      <h4 className="font-medium">Produtos do grupo: {group.name}</h4>
      <div className="flex gap-2"><Input aria-label="Editar nome do grupo funcional" value={rename} onChange={e=>setRename(e.target.value)} />
        <Button type="button" variant="outline" disabled={busy || !rename.trim() || rename.trim()===group.name} onClick={()=>act(async()=>{
          const label=rename.trim(); if(groups.some(g=>g.id!==group.id&&g.name.toLocaleLowerCase('pt-BR')===label.toLocaleLowerCase('pt-BR')))throw Error('Grupo com esse nome já cadastrado.');
          const {error}=await db.from('supply_groups').update({name:label}).eq('id',group.id);if(error)throw Error(error.message);
        })}>Renomear</Button></div>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Produto para vincular" className="min-w-0 flex-1 rounded border bg-background p-2 text-sm" value={productId} onChange={e => { setProductId(e.target.value); setVariantId(''); }}>
          <option value="">Escolha um produto cadastrado</option>
          {products.filter(p => p.unit === group.comparison_unit || variants.some(v => v.product_id === p.id && (v.unit ?? products.find(p=>p.id===v.product_id)?.unit) === group.comparison_unit)).map(p => <option key={p.id} value={p.id}>{p.name} · {p.category ?? 'Sem categoria'}</option>)}
        </select>
        {productId && variants.some(v => v.product_id === productId) && <select
          aria-label="Variante da matéria-prima" className="min-w-0 flex-1 rounded border bg-background p-2 text-sm"
          value={variantId} onChange={e => setVariantId(e.target.value)}>
          <option value="">Produto sem variante</option>
          {variants.filter(v => v.product_id === productId && (v.unit ?? products.find(p=>p.id===v.product_id)?.unit) === group.comparison_unit).map(v =>
            <option key={v.id} value={v.id}>{v.variant_name}</option>)}
        </select>}
        <Button type="button" disabled={busy || !group.is_active || !productId} onClick={addLink}>Vincular produto</Button>
      </div>
      {links.filter(l => l.supply_group_id === group.id).map(l => <div key={l.id} className="flex items-center justify-between gap-2 border-t py-2 text-sm">
        <span>{products.find(p => p.id === l.product_id)?.name ?? 'Produto indisponível'}{l.variant_id ? ' · ' + (variants.find(v => v.id === l.variant_id)?.variant_name ?? 'Variante indisponível') : ''} {l.is_active ? '' : '(inativo)'}</span>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => toggleLink(l)}>{l.is_active ? 'Desvincular' : 'Reativar'}</Button>
      </div>)}
    </section>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </CardContent></Card>;
}
