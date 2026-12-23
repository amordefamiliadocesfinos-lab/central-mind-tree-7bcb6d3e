import { supabase } from '@/integrations/supabase/client';
import { canonicalSupplyAlternatives, type SupplyAlternative, type SupplyCatalog, type SupplyGroup } from './canonicalSupplyGroups';

const db = supabase as any;

/** Única consulta canônica de alternativas: supply_groups + supply_group_product_links.
 * Não há fallback por categoria, family_id, nomes de marcas ou IDs fixos.
 */
export async function loadCanonicalSupplyGroups(): Promise<SupplyGroup[]> {
  const { data, error } = await db.from('supply_groups')
    .select('id,name,comparison_unit,is_active').eq('is_active', true).order('name');
  if (error) throw new Error('Não foi possível consultar grupos canônicos: ' + error.message);
  return (data ?? []) as SupplyGroup[];
}

export async function loadCanonicalSupplyAlternatives(groupId: string): Promise<SupplyAlternative[]> {
  if (!groupId) return [];
  const [groups, links] = await Promise.all([
    db.from('supply_groups').select('id,name,comparison_unit,is_active').eq('id', groupId),
    db.from('supply_group_product_links').select('supply_group_id,product_id,variant_id,is_active')
      .eq('supply_group_id', groupId).eq('is_active', true),
  ]);
  if (groups.error || links.error) throw new Error('Falha ao consultar vínculos canônicos de insumos');
  const productIds = [...new Set((links.data ?? []).map((link: {product_id: string}) => link.product_id))] as string[];
  if (!productIds.length) return [];
  const variantIds = [...new Set((links.data ?? []).map((link: {variant_id: string | null}) => link.variant_id).filter(Boolean))] as string[];
  const [products, variants] = await Promise.all([
    db.from('products').select('id,name,unit,is_active,deleted_at,variation_mode').in('id', productIds),
    variantIds.length
      ? db.from('product_variants').select('id,product_id,variant_name,unit,is_active').in('id', variantIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (products.error || variants.error) throw new Error('Falha ao consultar produtos vinculados aos grupos');
  return canonicalSupplyAlternatives({
    groups: groups.data ?? [], links: links.data ?? [],
    products: products.data ?? [], variants: variants.data ?? [],
  } as SupplyCatalog, groupId);
}
