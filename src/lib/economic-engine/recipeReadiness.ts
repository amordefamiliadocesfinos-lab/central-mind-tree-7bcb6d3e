export type RecipeItemEvidence = {
  id: string; component_label: string; qty: number | null; unit: string | null;
  mapping_status: string; relation: string | null; component_product_id: string | null;
  component_variant_id: string | null;
  component?: { id: string; unit: string | null; is_active: boolean; variation_mode: string; attributes?: Record<string, unknown> | null } | null;
  variant?: { id: string; product_id: string; unit: string | null; is_active: boolean } | null;
};

export type LitreConversion = {grams_per_litre:number;status:'estimated'|'measured';source:string;date:string};
/** Only an explicit conversion on the simple physical identity is accepted. */
export function readLitreConversion(attributes:Record<string,unknown>|null|undefined):LitreConversion|null {
  const c=attributes?.receita_litro_para_g as Partial<LitreConversion>|null|undefined;
  if(!c||typeof c!=='object'||typeof c.grams_per_litre!=='number'||!Number.isFinite(c.grams_per_litre)||c.grams_per_litre<=0
    ||(c.status!=='estimated'&&c.status!=='measured')||typeof c.source!=='string'||!c.source.trim()||typeof c.date!=='string'||!c.date.trim())return null;
  return c as LitreConversion;
}
export function normalizedRecipeQuantity(item:RecipeItemEvidence){
  const qty=item.qty===null?NaN:Number(item.qty), physicalUnit=item.variant?.unit??item.component?.unit;
  if(!Number.isFinite(qty)||qty<0||!item.unit?.trim()||!physicalUnit)return null;
  if(item.unit===physicalUnit)return {qty,unit:physicalUnit,conversion:null};
  if(item.unit!=='L'||physicalUnit!=='g'||item.component_variant_id!==null||item.component?.variation_mode!=='sem_variacao')return null;
  const conversion=readLitreConversion(item.component?.attributes);
  if(!conversion)return null;
  const normalized=qty*conversion.grams_per_litre;
  return Number.isFinite(normalized)?{qty:normalized,unit:'g',conversion}:null;
}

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
    if (!normalizedRecipeQuantity(item)) add('Conversão de unidade pendente: ' + (item.unit ?? '?') + ' → ' + (physicalUnit ?? '?'));
  }
  if (!positiveLines) issues.push({id:'no-positive-items', label:'Receita', reason:'Nenhum ingrediente com quantidade positiva'});
  return {positiveLines, issues, ready: issues.length === 0};
}

