export type RecipeItemEvidence = {
  id: string; component_label: string; qty: number | null; unit: string | null;
  mapping_status: string; relation: string | null; component_product_id: string | null;
  component_variant_id: string | null;
  component?: { id: string; unit: string | null; is_active: boolean; variation_mode: string } | null;
  variant?: { id: string; product_id: string; unit: string | null; is_active: boolean } | null;
};

export function recipeReadiness(items: RecipeItemEvidence[]) {
  const issues: Array<{id: string; label: string; reason: string}> = [];
  let positiveLines = 0;
  const seen = new Set<string>();
  const identities = new Set<string>();
  for (const item of items) {
    const add = (reason: string) => issues.push({id: item.id, label: item.component_label, reason});
    if (!item.id || seen.has(item.id)) { add('Identidade de linha duplicada ou ausente'); continue; }
    seen.add(item.id);
    const qty = item.qty === null ? NaN : Number(item.qty);
    if (!Number.isFinite(qty) || qty < 0) { add('Quantidade inválida ou ausente'); continue; }
    // The existing batch writer ignores explicit zero quantities (e.g. acid not used).
    if (qty === 0) continue;
    positiveLines++;
    const identity = JSON.stringify([item.component_product_id,item.component_variant_id]);
    if (identities.has(identity)) { add('Identidade física repetida em linhas positivas'); continue; }
    identities.add(identity);
    if (item.mapping_status !== 'mapeado' || (item.relation ?? 'quantidade') !== 'quantidade') { add('Mapeamento físico pendente'); continue; }
    const p = item.component;
    const v = item.variant;
    if (!p?.is_active || p.id !== item.component_product_id || (item.component_variant_id ? p.variation_mode === 'sem_variacao' || !v?.is_active || v.id !== item.component_variant_id || v.product_id !== p.id : p.variation_mode === 'variacoes_fisicas')) { add('Identidade física não confirmada'); continue; }
    const physicalUnit = v?.unit ?? p.unit;
    if (!item.unit || !physicalUnit || item.unit !== physicalUnit) add('Conversão de unidade pendente: ' + (item.unit ?? '?') + ' → ' + (physicalUnit ?? '?'));
  }
  if (!positiveLines) issues.push({id:'no-positive-items', label:'Receita', reason:'Nenhum ingrediente com quantidade positiva'});
  return {positiveLines, issues, ready: issues.length === 0};
}
