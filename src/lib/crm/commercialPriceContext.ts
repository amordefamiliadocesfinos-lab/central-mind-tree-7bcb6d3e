import { supabase } from '@/integrations/supabase/client';
import { validateDirectPriceTable, resolveDirectPriceReference, matchesDirectCommercialUnit, directCommercialDate, type DirectPriceTier, type DirectPriceTable } from '@/lib/operations/commercialPricing';

type Tier = DirectPriceTier;
type OfficialTable = DirectPriceTable;
export interface CrmCommercialPriceRow {
  id?: string;
  name: string;
  is_active: boolean;
  deleted_at?: string | null;
  attributes?: { crm_direct_whatsapp_price_table?: OfficialTable } | null;
}

const FAMILIES = [
  { name: 'TRUFA ARTESANAL 30G', label: 'Trufa 30g', terms: ['trufa 30g', 'trufa 30 g'] },
  { name: 'TRUFA ARTESANAL 40G', label: 'Trufa 40g', terms: ['trufa 40g', 'trufa 40 g'] },
  { name: 'CHOCOIM ARTESANAL 34G AMENDOIM - EMBALAGEM FLOWPACK', label: 'Chocoim 34g', terms: ['chocoim'] },
  { name: 'ALFAJOR ARTESANAL 60G DOCE DE LEITE', label: 'Alfajor 60g', terms: ['alfajor'] },
  { name: 'Caseirinho Artesanal 32g Amendoim – Cobertura de Chocolate Variado', label: 'Caseirinho 32g', terms: ['caseirinho'] },
  { name: 'Pé de Moça Artesanal 35g Amendoim – Embalagem Flowpack', label: 'Pé de Moça 35g', terms: ['pe de moca'] },
  { name: 'Torrão Artesanal 70g Amendoim – Embalagem Flowpack', label: 'Torrão 70g', terms: ['torrao'] },
] as const;

const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const currency = (value: number) => 'R$ ' + value.toFixed(2).replace('.', ',');

function requestedFamilies(message: string) {
  const text = normalize(message).replace(/\btrufas\b/g,'trufa').replace(/\bartesanais\b/g,'artesanal');
  // The approved table is for the artisan line, not Doce Essência.
  // A named but unpriced line must not be replaced by a different product.
  if (/\bdoce essencia\b/.test(text)) return [];
  const named = FAMILIES.filter(f => !f.name.includes('TRUFA') && f.terms.some(term => text.includes(term)));
  if (!/\btrufa\b/.test(text)) return named;
  const weights=[...new Set([...text.matchAll(/\b(\d+)\s*g\b/g)].map(m=>m[1]))];
  // More than one weight can be an alternative, not a single quantity.
  if(weights.length && weights.some(w=>!['30','40'].includes(w))) return [];
  const trufas=FAMILIES.slice(0,2).filter(f=>!weights.length||weights.some(w=>f.label.endsWith(w+'g')));
  return [...trufas,...named];
}

export function requestedQuantity(message: string): number | null {
  const text = normalize(message);
  // Fractional quantities and thousands separators cannot be truncated to a suffix.
  if(/\d[.,]\d/.test(text))return null;
  const matches = [...text.matchAll(/\b(\d{1,6})\s*(unidades?|un\.?|trufas?|bandejas?|alfajor(?:es)?|chocoim)\b/g)]
    .map(m => Number(m[1])).filter(n => Number.isSafeInteger(n) && n > 0);
  return matches.length === 1 ? matches[0] : null;
}

function validateTable(table: OfficialTable | undefined, qty: number | null, unit: 'unit' | 'bandeja', today: string): Tier | null {
  if (!table || table.unit !== unit) return null;
  return validateDirectPriceTable(table, qty ?? 1, today);
}

/**
 * Consulta numérica para conferência não-invasiva da venda.
 * Não arredonda quantidade física para apresentação comercial e não
 * escolhe preço negociado automaticamente.
 */
export function getOfficialWhatsappTierPrice(
  rows: CrmCommercialPriceRow[], productName: string, commercialQuantity: number,
  today = directCommercialDate(),
): number | null {
  if (!Number.isSafeInteger(commercialQuantity) || commercialQuantity < 1) return null;
  const family = FAMILIES.find(item => item.name === productName);
  if (!family) return null;
  const matches = rows.filter(row => row.name === productName && row.is_active && !row.deleted_at);
  if (matches.length !== 1) return null;
  const unit = family.name.includes('TRUFA') || family.name.includes('CHOCOIM') ? 'unit' : 'bandeja';
  const reference = resolveDirectPriceReference(rows, productName, commercialQuantity, today);
  return reference?.unit === unit ? reference.unitPrice : null;
}

/** Consulta somente os níveis oficialmente aprovados no próprio produto. */
export type PricePresentation = {product_id:string;is_active:boolean;commercial_unit_label:string;conversion_factor:number};
export function getOfficialWhatsappPriceQuote(
  rows: CrmCommercialPriceRow[], message: string, today = directCommercialDate(),
  presentations?: PricePresentation[],
): string | null {
  const families = requestedFamilies(message);
  if (!families.length) return null;
  const qty = requestedQuantity(message);
  const text = normalize(message);
  const wholesale = /\b(?:atacado|revenda|pedido minimo|quantidade minima|tabela)\b/.test(text);
  const mixedFamilies = families.length>1 && !families.every(f=>f.name.includes('TRUFA'));
  const ambiguousPresentation = /\b(?:caixas?|kits?|pacotes?|displays?)\b/.test(text) || /\d[.,]\d/.test(text);
  const lines: string[] = [];
  let needsPresentationCheck=false;
  for (const family of families) {
    const matching = rows.filter(r => r.name === family.name && r.is_active && !r.deleted_at);
    if (matching.length !== 1) return null;
    const table = matching[0].attributes?.crm_direct_whatsapp_price_table;
    const unit = family.name.includes('TRUFA') || family.name.includes('CHOCOIM') ? 'unit' : 'bandeja';
    // PR #453 approved only the matching commercial shape, never a caixa/display equivalence.
    // Without live presentation evidence only the historic Alfajor rule is known.
    const compatibleBandeja = unit !== 'bandeja' || (family.label === 'Alfajor 60g' &&
      (presentations === undefined || (Boolean(matching[0].id) && presentations.some(p =>
        p.product_id === matching[0].id && p.is_active &&
        matchesDirectCommercialUnit({product_id:p.product_id,commercial_quantity:1,commercial_presentation:p},'bandeja')))));
    if (!compatibleBandeja) needsPresentationCheck=true;
    const quantity = !compatibleBandeja || mixedFamilies || ambiguousPresentation || (unit==='bandeja' && !/\b\d+\s*bandejas?\b/.test(text)) || (unit==='unit' && /\b\d+\s*bandejas?\b/.test(text)) ? null : qty;
    const tier = validateTable(table, quantity, unit, today);
    if (!tier) return null;
    if(wholesale && quantity===null && table){
      const ranges=[...table.prices].sort((a,b)=>a.min_qty-b.min_qty).map(t=>`${t.min_qty}${t.max_qty===null?'+':t.max_qty===t.min_qty?'':'–'+t.max_qty}: ${currency(t.price_brl)}`);
      lines.push(family.label+': '+ranges.join(' | ')+' por '+(unit==='unit'?'unidade':'bandeja')+' (faixas de preço, não mínimo obrigatório)');
      continue;
    }
    const description = quantity === null
      ? 'varejo (' + tier.min_qty + (tier.max_qty === 1 ? '' : ' a ' + tier.max_qty) + ' ' + (unit === 'unit' ? 'unidades' : 'bandejas') + ')'
      : quantity + ' ' + (unit === 'unit' ? 'unidades' : 'bandejas') + ' · ' + (tier.level === 'varejo' ? 'varejo' : tier.level.replace('_', ' '));
    lines.push(family.label + ': ' + currency(tier.price_brl) + ' por ' + (unit === 'unit' ? 'unidade' : 'bandeja') + ' — ' + description);
  }
  return lines.join('; ')+(needsPresentationCheck ? '. Unidade comercial da tabela: bandeja; equivalência com a apresentação cadastrada ainda precisa ser confirmada' : '')+(mixedFamilies || ambiguousPresentation || (qty!==null && families.some(f=>!f.name.includes('TRUFA')&&!f.name.includes('CHOCOIM')) && !/\b\d+\s*bandejas?\b/.test(text)) ? '. Valores de referência: confirme a quantidade por produto e a apresentação comercial antes de calcular o total' : '');
}

/** Leitura compartilhada para sugestão e formulário; sem preço em cache como autoridade. */
export async function readOfficialWhatsappPriceRows():Promise<CrmCommercialPriceRow[]> {
  const {data,error,count}=await supabase.from('products')
    .select('id,name,is_active,deleted_at,attributes',{count:'exact'})
    .eq('is_active',true).is('deleted_at',null).order('id').limit(1000);
  if(error||!data||count!==data.length)throw Error('Leitura incompleta da tabela comercial oficial');
  return data as unknown as CrmCommercialPriceRow[];
}

/** An explicit single-product budget question, not an inferred spending limit. */
export function parseCrmBudgetQuestion(message:string):{product:string;unit:'unit'|'bandeja';budgetCents:number}|null{
  const text=normalize(message).trim().replace(/\btrufas\b/g,'trufa').replace(/\balfajores\b/g,'alfajor');
  const match=/^quantas\s+(unidades|bandejas)\s+de\s+([a-z0-9 ]+?)\s+(?:consigo|posso)\s+comprar\s+com\s+r\$\s*(\d{1,7})(?:,(\d{1,2}))?\s*\??$/.exec(text);
  if(!match)return null;
  const product=match[2].trim();
  const budgetCents=Number(match[3])*100+Number((match[4]??'').padEnd(2,'0'));
  if(!Number.isSafeInteger(budgetCents)||budgetCents<=0)return null;
  return {product,unit:match[1]==='unidades'?'unit':'bandeja',budgetCents};
}

/** Budget composition uses the existing canonical tier resolver for every candidate.
 * Goods subtotal only; not a commitment, stock reservation, freight or special price.
 */
export function getOfficialWhatsappBudgetAlternatives(
  rows:CrmCommercialPriceRow[],message:string,today=directCommercialDate(),presentations:PricePresentation[]=[],
):string|null{
  const request=parseCrmBudgetQuestion(message);
  if(!request)return null;
  const family=FAMILIES.find(f=>f.terms.some(term=>term===request.product)||normalize(f.label)===request.product);
  if(!family)return null;
  const matches=rows.filter(row=>row.name===family.name&&row.is_active&&!row.deleted_at);
  if(matches.length!==1)return null;
  const row=matches[0],table=row.attributes?.crm_direct_whatsapp_price_table;
  if(!table||table.unit!==request.unit||!validateDirectPriceTable(table,1,today))return null;
  // The direct-sale pricing contract already permits physical units and the
  // registered 18-unit Alfajor bandeja; do not infer other presentations.
  if(request.unit==='bandeja'&&(family.label!=='Alfajor 60g'||!row.id||
    !presentations.some(p=>p.product_id===row.id&&p.is_active&&matchesDirectCommercialUnit({product_id:p.product_id,commercial_quantity:1,commercial_presentation:p},'bandeja'))))return null;
  if(getOfficialWhatsappTierPrice(rows,family.name,1,today)===null)return null;
  const candidates:{qty:number;unitCents:number;totalCents:number}[]=[];
  for(const tier of table.prices){
    const unitCents=Math.round(tier.price_brl*100);
    if(!Number.isSafeInteger(unitCents)||unitCents<=0||Math.abs(tier.price_brl*100-unitCents)>1e-7)return null;
    const qty=Math.min(Math.floor(request.budgetCents/unitCents),tier.max_qty??Number.MAX_SAFE_INTEGER);
    if(qty<tier.min_qty)continue;
    const official=getOfficialWhatsappTierPrice(rows,family.name,qty,today);
    if(official===null||Math.abs(official*100-unitCents)>1e-7)return null;
    const totalCents=qty*unitCents;
    if(!Number.isSafeInteger(totalCents)||totalCents>request.budgetCents)return null;
    candidates.push({qty,unitCents,totalCents});
  }
  candidates.sort((a,b)=>b.qty-a.qty);
  const unit=request.unit==='unit'?'unidades':'bandejas';
  if(!candidates.length)return family.label+': não foi encontrada quantidade inteira que caiba no orçamento de produtos informado pela tabela vigente. Não significa recusa comercial.';
  return family.label+' — '+candidates.slice(0,2).map(c=>c.qty+' '+unit+' a '+currency(c.unitCents/100)+' = '+currency(c.totalCents/100)).join('; ')
    +'. Subtotais somente de produtos; confirmar composição, disponibilidade, frete e condição negociada antes de apresentar proposta.';
}

async function readOfficialPricePresentations(ids:string[]):Promise<PricePresentation[]>{
  if(!ids.length)return [];
  const {data,error,count}=await (supabase as any).from('commercial_presentations')
    .select('id,product_id,is_active,commercial_unit_label,conversion_factor',{count:'exact'})
    .in('product_id',ids).eq('is_active',true).order('id').limit(1000);
  if(error||!data||count!==data.length)throw Error('Leitura incompleta das apresentações oficiais');
  return data as PricePresentation[];
}

export async function lookupOfficialWhatsappBudgetAlternatives(message:string):Promise<string|null>{
  if(!parseCrmBudgetQuestion(message))return null;
  const rows=await readOfficialWhatsappPriceRows();
  const ids=rows.filter(row=>row.id&&row.attributes?.crm_direct_whatsapp_price_table).map(row=>row.id!);
  return getOfficialWhatsappBudgetAlternatives(rows,message,undefined,await readOfficialPricePresentations(ids));
}

/** Consulta o banco ao gerar a sugestão; jamais usa preços históricos/cache. */
export async function lookupOfficialWhatsappPriceQuote(message: string): Promise<string | null> {
  const names = requestedFamilies(message).map(f => f.name);
  if (!names.length) return null;
  const rows=await readOfficialWhatsappPriceRows();
  const ids=rows.filter(r=>names.some(n=>n===r.name)&&r.id).map(r=>r.id!);
  if(!ids.length)return null;
  return getOfficialWhatsappPriceQuote(rows,message,undefined,await readOfficialPricePresentations(ids));
}
