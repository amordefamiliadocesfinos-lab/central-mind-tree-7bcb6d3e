import { supabase } from '@/integrations/supabase/client';
import { validateDirectPriceTable, resolveDirectPriceReference, matchesDirectCommercialUnit, directPricingMultiplier, directPresentationPriceCents, directCommercialDate, type DirectPriceTier, type DirectPriceTable } from '@/lib/operations/commercialPricing';

import { currentCrmProposalDecision } from './recentCommercialReference';
import { reusableQuoteQuantity } from './saleProductSearch';
import { parseBrazilianCurrencyInput } from '@/lib/currencyInput';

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

/** Internal, identity-bound evidence for catalogue discovery. No assumed
 * commercial quantity, no quotation, no catalogue/variant default price,
 * no marketplace or negotiated-price substitution. Reuses the direct table
 * validator and tier resolver; a new approved product needs no family alias.
 */
export function describeRegisteredDirectPrice(
  rows:CrmCommercialPriceRow[],product:{id:string;name:string},
  presentations:PricePresentation[],today=directCommercialDate(),
):string{
  const matches=rows.filter(r=>r.name===product.name&&r.is_active&&!r.deleted_at);
  if(matches.length!==1||matches[0].id!==product.id)return 'Preço WhatsApp direto: identidade da fonte não reconciliada; conferir.';
  const table=matches[0].attributes?.crm_direct_whatsapp_price_table;
  if(!table)return 'Preço WhatsApp direto: sem tabela específica registrada. Preço cadastral, marketplace ou histórico não equivalem a condição aprovada; confira o valor no fluxo de venda.';
  try{
    if(!validateDirectPriceTable(table,1,today))return 'Preço WhatsApp direto: tabela fora da vigência ou inválida; conferir.';
    const tiers=[...table.prices].sort((a,b)=>a.min_qty-b.min_qty).map(t=>{
      const ref=resolveDirectPriceReference(rows,product.name,t.min_qty,today);
      if(!ref||ref.unit!==table.unit)throw Error('unreconciled tier');
      return t.min_qty+(t.max_qty===null?'+':t.max_qty===t.min_qty?'':'–'+t.max_qty)+': '+currency(ref.unitPrice);
    });
    const unit=table.unit==='bandeja'?'bandeja':'unidade';
    const compatible=presentations.some(p=>p.product_id===product.id&&p.is_active&&directPricingMultiplier(product.name,p,table.unit)!==null);
    return 'Tabela WhatsApp direto vigente desde '+table.valid_from+(table.valid_until?' até '+table.valid_until:'')+' · preço por '+unit+' · faixas de quantidade: '+tiers.join(' | ')+'. '+(compatible?'Existe apresentação cadastrada com unidade comercial compatível, diretamente ou por equivalência autorizada.':'Equivalência com a apresentação comercial solicitada precisa ser conferida.')+' Referência interna da tabela, não cotação, total, desconto ou condição negociada.';
  }catch{return 'Preço WhatsApp direto: tabela inválida ou não reconciliada; conferir.';}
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

type BudgetProduct={product:string;unit:'unit'|'bandeja'};
type BudgetCandidate={qty:number;unitCents:number;totalCents:number};
type ResolvedBudgetProduct={family:typeof FAMILIES[number];table:OfficialTable;unit:'unit'|'bandeja'};

/** Preserve an explicitly fixed line; allocate only the remaining goods budget. */
export function parseCrmMixedBudgetQuestion(message:string):{fixed:BudgetProduct&{qty:number};flexible:BudgetProduct;budgetCents:number}|null{
  const t=normalize(message).trim().replace(/\btrufas\b/g,'trufa').replace(/\balfajores\b/g,'alfajor');
  if(/\b(?:frete|desconto|parcelamento|estoque|entrega|disponibilidade|pagamento)\b/.test(t))return null;
  const m=/^com\s+r\$\s*(\d{1,7})(?:,(\d{1,2}))?,?\s+quero\s+(\d{1,6})\s+(unidades?|bandejas?)\s+de\s+([a-z0-9 ]+?)\s+e\s+o\s+restante\s+em\s+(unidades|bandejas)\s+de\s+([a-z0-9 ]+?)\s*[.?!]?$/.exec(t);
  if(!m)return null;
  const budgetCents=Number(m[1])*100+Number((m[2]??'').padEnd(2,'0'));
  const qty=Number(m[3]);
  if(!Number.isSafeInteger(budgetCents)||budgetCents<=0||!Number.isSafeInteger(qty)||qty<=0)return null;
  return {budgetCents,fixed:{qty,unit:m[4].startsWith('unidade')?'unit':'bandeja',product:m[5].trim()},
    flexible:{unit:m[6]==='unidades'?'unit':'bandeja',product:m[7].trim()}};
}

/** Explicit resale purpose and product/unit preferences; no inferred assortment. */
export function parseCrmResaleBudgetQuestion(message:string):{budgetCents:number;products:BudgetProduct[]}|null{
  const t=normalize(message).trim().replace(/\btrufas\b/g,'trufa').replace(/\balfajores\b/g,'alfajor');
  if(/\b(?:frete|desconto|parcelamento|estoque|entrega|disponibilidade|pagamento|lucro|margem)\b/.test(t))return null;
  const m=/^com\s+r\$\s*(\d{1,7})(?:,(\d{1,2}))?,?\s+quero\s+(?:montar\s+)?um\s+pedido\s+(?:diversificado\s+)?para\s+revenda\s+com\s+([a-z0-9 ,]+?)\s*[.?!]?$/.exec(t);
  if(!m)return null;
  const budgetCents=Number(m[1])*100+Number((m[2]??'').padEnd(2,'0'));
  const parts=m[3].split(/\s*,\s*(?:e\s+)?|\s+e\s+/);
  if(!Number.isSafeInteger(budgetCents)||budgetCents<=0||parts.length<2||parts.length>4)return null;
  const products:BudgetProduct[]=[];
  for(const part of parts){
    const p=/^(unidades|bandejas)\s+de\s+([a-z0-9 ]+)$/.exec(part.trim());
    if(!p)return null;
    products.push({unit:p[1]==='unidades'?'unit':'bandeja',product:p[2].trim()});
  }
  return {budgetCents,products};
}

/** Internal input to the existing budget resolver, not a customer message.
 * Use only exact identified families and canonical commercial units.
 */
export function buildCrmQualifiedBudgetReference(budgetCents:number,preferences:string[]):string|null{
  if(!Number.isSafeInteger(budgetCents)||budgetCents<=0||preferences.length<1||preferences.length>4)return null;
  const families=preferences.map(value=>{
    const t=normalize(value).trim().replace(/\btrufas\b/g,'trufa').replace(/\balfajores\b/g,'alfajor');
    return FAMILIES.find(f=>f.terms.some(term=>term===t)||normalize(f.label)===t);
  });
  if(families.some(f=>!f)||new Set(families.map(f=>f?.name)).size!==families.length)return null;
  const parts=families.map(f=>{
    const unit=f!.name.includes('TRUFA')||f!.name.includes('CHOCOIM')?'unidades':'bandejas';
    return unit+' de '+f!.label;
  });
  const amount=currency(budgetCents/100);
  if(parts.length===1)return 'Quantas '+parts[0]+' consigo comprar com '+amount+'?';
  return 'Com '+amount+', quero um pedido para revenda com '+parts.join(', ')+'.';
}

function resolveBudgetProduct(rows:CrmCommercialPriceRow[],request:BudgetProduct,today:string,presentations:PricePresentation[]):ResolvedBudgetProduct|null{
  const family=FAMILIES.find(f=>f.terms.some(term=>term===request.product)||normalize(f.label)===request.product);
  if(!family)return null;
  const matches=rows.filter(row=>row.name===family.name&&row.is_active&&!row.deleted_at);
  if(matches.length!==1)return null;
  const row=matches[0],table=row.attributes?.crm_direct_whatsapp_price_table;
  if(!table||table.unit!==request.unit||!validateDirectPriceTable(table,1,today))return null;
  if(request.unit==='bandeja'&&(family.label!=='Alfajor 60g'||!row.id||
    !presentations.some(p=>p.product_id===row.id&&p.is_active&&matchesDirectCommercialUnit({product_id:p.product_id,commercial_quantity:1,commercial_presentation:p},'bandeja'))))return null;
  if(getOfficialWhatsappTierPrice(rows,family.name,1,today)===null)return null;
  return {family,table,unit:request.unit};
}

function priceBudgetLine(rows:CrmCommercialPriceRow[],product:ResolvedBudgetProduct,qty:number,today:string):BudgetCandidate|null{
  const price=getOfficialWhatsappTierPrice(rows,product.family.name,qty,today);
  if(price===null)return null;
  const unitCents=Math.round(price*100),totalCents=qty*unitCents;
  if(!Number.isSafeInteger(unitCents)||unitCents<=0||Math.abs(price*100-unitCents)>1e-7||!Number.isSafeInteger(totalCents))return null;
  return {qty,unitCents,totalCents};
}

/** Budget composition uses the existing canonical tier resolver for every candidate. */
/** Optimize whole presentations, using equivalent base units for tier and
 * budget. baseOffset covers the other line of the same product; returned
 * totalCents includes that offset. Old single-unit callers default to 1/0.
 */
export function boundedBudgetCandidates(table:OfficialTable,budgetCents:number,maxQuantity:number,today:string,priceForQuantity:(baseQuantity:number)=>number|null,multiplier=1,baseOffset=0):BudgetCandidate[]|null{
  if(!Number.isSafeInteger(budgetCents)||budgetCents<0||!Number.isSafeInteger(maxQuantity)||maxQuantity<0||!Number.isSafeInteger(multiplier)||multiplier<1||!Number.isSafeInteger(baseOffset)||baseOffset<0||!validateDirectPriceTable(table,1,today))return null;
  const candidates:BudgetCandidate[]=[];
  for(const tier of table.prices){
    const baseCents=directPresentationPriceCents(tier.price_brl,1);
    const unitCents=directPresentationPriceCents(tier.price_brl,multiplier);
    if(baseCents===null||unitCents===null)return null;
    const minQty=Math.max(1,Math.ceil((tier.min_qty-baseOffset)/multiplier));
    const maxTier=tier.max_qty===null?Number.MAX_SAFE_INTEGER:Math.floor((tier.max_qty-baseOffset)/multiplier);
    const qty=Math.min(Math.floor((Math.floor(budgetCents/baseCents)-baseOffset)/multiplier),maxTier,maxQuantity);
    if(qty<minQty)continue;
    const baseQuantity=qty*multiplier+baseOffset;
    const totalCents=baseQuantity*baseCents;
    if(!Number.isSafeInteger(baseQuantity)||!Number.isSafeInteger(totalCents)||totalCents>budgetCents)return null;
    const price=priceForQuantity(baseQuantity);
    if(price===null||directPresentationPriceCents(price,1)!==baseCents)return null;
    candidates.push({qty,unitCents,totalCents});
  }
  return candidates.sort((a,b)=>b.qty-a.qty);
}
function budgetCandidates(rows:CrmCommercialPriceRow[],product:ResolvedBudgetProduct,budgetCents:number,today:string):BudgetCandidate[]|null{
  return boundedBudgetCandidates(product.table,budgetCents,Number.MAX_SAFE_INTEGER,today,qty=>getOfficialWhatsappTierPrice(rows,product.family.name,qty,today));
}
const budgetLineText=(product:ResolvedBudgetProduct,line:BudgetCandidate)=>
  line.qty+' '+(product.unit==='unit'?(line.qty===1?'unidade':'unidades'):(line.qty===1?'bandeja':'bandejas'))+' a '+currency(line.unitCents/100)+' = '+currency(line.totalCents/100);
const budgetCaveat='. Subtotais somente de produtos; confirmar composição, disponibilidade, frete e condição negociada antes de apresentar proposta.';

/** Equal investment reference, with a one-presentation floor for each requested
 * family. Reuse canonical candidates; never rank by presumed demand or profit.
 * A second reference uses available residual in the explicit list order.
 */
function resaleBudgetAlternatives(rows:CrmCommercialPriceRow[],request:NonNullable<ReturnType<typeof parseCrmResaleBudgetQuestion>>,today:string,presentations:PricePresentation[]):string|null{
  const resolved=request.products.map(p=>resolveBudgetProduct(rows,p,today,presentations));
  if(resolved.some(p=>p===null))return null;
  const products=resolved as ResolvedBudgetProduct[];
  if(new Set(products.map(p=>p.family.name)).size!==products.length)return null;
  const initial=products.map(p=>priceBudgetLine(rows,p,1,today));
  if(initial.some(p=>p===null))return null;
  const floors=initial as BudgetCandidate[];
  const floorTotal=floors.reduce((sum,l)=>sum+l.totalCents,0);
  if(!Number.isSafeInteger(floorTotal))return null;
  const note=' Rentabilidade não estimada: confirmar preços efetivos de revenda, despesas e perdas do cliente.';
  if(floorTotal>request.budgetCents)return 'O orçamento não cobre a referência inicial de uma unidade comercial de cada produto solicitado ('+currency(floorTotal/100)+'). Confira as preferências com o cliente antes de alterar o mix'+budgetCaveat+note;
  // Reserve expensive presentations before allocating the remaining equal shares.
  const caps=new Array<number>(products.length).fill(0);
  let remaining=request.budgetCents;
  let open=products.map((_,i)=>i);
  while(open.length){
    const share=Math.floor(remaining/open.length);
    const expensive=open.filter(i=>floors[i].totalCents>share);
    if(!expensive.length){
      open.forEach((i,n)=>{caps[i]=share+(n<remaining%open.length?1:0);});
      break;
    }
    for(const i of expensive){caps[i]=floors[i].totalCents;remaining-=caps[i];}
    open=open.filter(i=>!expensive.includes(i));
  }
  const balanced:BudgetCandidate[]=[];
  for(let i=0;i<products.length;i++){
    const candidates=budgetCandidates(rows,products[i],caps[i],today);
    if(!candidates?.length)return null;
    balanced.push(candidates[0]);
  }
  const sum=(lines:BudgetCandidate[])=>lines.reduce((total,line)=>total+line.totalCents,0);
  const describe=(lines:BudgetCandidate[])=>products.map((p,i)=>p.family.label+': '+budgetLineText(p,lines[i])).join('; ')
    +'; total dos produtos '+currency(sum(lines)/100)+'; saldo '+currency((request.budgetCents-sum(lines))/100);
  const expanded=balanced.map(line=>({...line}));
  for(let i=0;i<products.length;i++){
    const free=request.budgetCents-sum(expanded);
    const candidates=budgetCandidates(rows,products[i],expanded[i].totalCents+free,today);
    if(!candidates?.length)return null;
    const candidate=candidates[0];
    if(candidate.qty>expanded[i].qty)expanded[i]=candidate;
  }
  if(sum(balanced)>request.budgetCents||sum(expanded)>request.budgetCents)return null;
  return 'Mix para revenda — distribuição aproximada por investimento (critério de referência, não preferência presumida): '+describe(balanced)
    +(expanded.some((line,i)=>line.qty!==balanced[i].qty)?' | Alternativa de aproveitamento do saldo na ordem informada: '+describe(expanded):'')
    +budgetCaveat+note;
}

/** Goods subtotal only; not a commitment, stock reservation, freight or special price. */
export function getOfficialWhatsappBudgetAlternatives(
  rows:CrmCommercialPriceRow[],message:string,today=directCommercialDate(),presentations:PricePresentation[]=[],
):string|null{
  const resale=parseCrmResaleBudgetQuestion(message);
  if(resale)return resaleBudgetAlternatives(rows,resale,today,presentations);
  const mixed=parseCrmMixedBudgetQuestion(message);
  if(mixed){
    const fixed=resolveBudgetProduct(rows,mixed.fixed,today,presentations);
    const flexible=resolveBudgetProduct(rows,mixed.flexible,today,presentations);
    // Never split the same product into separate tiers, or drop a requested line.
    if(!fixed||!flexible||fixed.family.name===flexible.family.name)return null;
    const fixedLine=priceBudgetLine(rows,fixed,mixed.fixed.qty,today);
    if(!fixedLine)return null;
    const fixedText=fixed.family.label+': '+budgetLineText(fixed,fixedLine);
    const remaining=mixed.budgetCents-fixedLine.totalCents;
    if(remaining<0)return fixedText+'. A quantidade fixa ultrapassa o orçamento informado em '+currency(-remaining/100)+' e não deixa orçamento para o outro produto; conferir com o cliente antes de alterar a composição'+budgetCaveat;
    if(remaining===0)return fixedText+'. A quantidade fixa não deixa orçamento para o outro produto; conferir com o cliente antes de alterar a composição'+budgetCaveat;
    const candidates=budgetCandidates(rows,flexible,remaining,today);
    if(!candidates)return null;
    if(!candidates.length)return fixedText+'. Não foi encontrada quantidade inteira do segundo produto dentro do saldo de '+currency(remaining/100)+'. Preserve a quantidade fixa e confira a composição com o cliente'+budgetCaveat;
    return 'Quantidade fixa preservada — '+fixedText+'. Alternativas com '+flexible.family.label+': '+candidates.slice(0,2).map(line=>{
      const total=fixedLine.totalCents+line.totalCents;
      return budgetLineText(flexible,line)+'; total dos produtos '+currency(total/100)+'; saldo '+currency((mixed.budgetCents-total)/100);
    }).join(' | ')+budgetCaveat;
  }
  const request=parseCrmBudgetQuestion(message);
  if(!request)return null;
  const product=resolveBudgetProduct(rows,request,today,presentations);
  if(!product)return null;
  const candidates=budgetCandidates(rows,product,request.budgetCents,today);
  if(!candidates)return null;
  if(!candidates.length)return product.family.label+': não foi encontrada quantidade inteira que caiba no orçamento de produtos informado pela tabela vigente. Não significa recusa comercial.';
  return product.family.label+' — '+candidates.slice(0,2).map(c=>budgetLineText(product,c)).join('; ')+budgetCaveat;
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
  if(!parseCrmBudgetQuestion(message)&&!parseCrmMixedBudgetQuestion(message)&&!parseCrmResaleBudgetQuestion(message))return null;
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


export type AcceptedCrmProposalLine={productName:string;label:string;unit:'unit'|'bandeja';quantity:number;unitCents:number;totalCents:number;variantLabel?:string};
type ProposalSourceMessage={id:string;conversation_id:string;direction?:string|null;sender?:string|null;message_type?:string|null;delivery_status?:string|null;source?:string|null;content?:string|null;created_at?:string|null};
export type AcceptedCrmProposalReference={proposalId:string;acceptanceId:string;original:string;accepted:string;lines:AcceptedCrmProposalLine[];terms?:{shippingCents?:number;discountCents?:number;paymentMethod?:string;totalCents:number;productsOnly:boolean}};

/** Recognize fully accounted natural-language quotes. Values come from the
 * message, not the current table; nonrecognized prose stays literal.
 */
function parseNaturalAcceptedProposal(original:string):Pick<AcceptedCrmProposalReference,'lines'|'terms'>|null{
  const text=normalize(original).trim().replace(/[.!]\s*$/,'');
  const total=/(?:[;,\n]\s*|\.\s+)(?:total(?: dos produtos| de)?|fica tudo(?: em)?|fica em|da um total de)\s*:?\s*r\$\s*(\d{1,9})(?:,(\d{2}))?(\s+em produtos)?$/.exec(text);
  if(!total||total.index===0)return null;
  const amount=(whole:string,fraction?:string)=>Number(whole)*100+Number(fraction??0);
  const totalCents=amount(total[1],total[2]);
  const productsOnly=Boolean(total[3]||/total dos produtos/.test(total[0]));
  let body=text.slice(0,total.index).trim().replace(/^(?:proposta\s*:\s*|posso fazer\s+|podemos fazer\s+|para\s+)/,'');
  let shippingCents:number|undefined,discountCents:number|undefined,paymentMethod:string|undefined;
  // Explicit commercial conditions are references, not proof of receipt.
  const termParts=body.split(/[;\n]+/).map(t=>t.trim()).filter(Boolean);
  while(termParts.length>1){
    const last=termParts.at(-1)!;
    const money=/^(frete(?: cobrado)?|desconto(?: acordado)?)\s*:?\s*r\$\s*(\d{1,9})(?:,(\d{2}))?$/.exec(last);
    const payment=/^pagamento\s+(?:via|por|no|em)\s+(pix|dinheiro|cartao de credito|cartao de debito|boleto)$/.exec(last);
    if(money){
      if(money[1].startsWith('frete')){if(shippingCents!==undefined)return null;shippingCents=amount(money[2],money[3]);}
      else{if(discountCents!==undefined)return null;discountCents=amount(money[2],money[3]);}
    }else if(payment){
      if(paymentMethod!==undefined)return null;
      paymentMethod=payment[1];
    }else break;
    termParts.pop();
  }
  body=termParts.join('; ');
  if(productsOnly&&(shippingCents!==undefined||discountCents!==undefined))return null;
  const lines:AcceptedCrmProposalLine[]=[];
  const linePattern=/^([1-9]\d{0,5}|um|uma)\s+(?:(unidades?|bandejas?)\s+de\s+)?(trufas?\s+(?:de\s+)?(?:30|40)\s*g|chocoim(?:\s+34\s*g)?|alfajor(?:es)?(?:\s+(?:de\s+)?60\s*g)?)(?:\s+sabor\s+([a-z ]{2,40}?))?\s*(?:,\s*a tabela do whatsapp fica em|por|a)\s+r\$\s*(\d{1,7})(?:,(\d{2}))?(?:\s+(cada|por unidade|por bandeja))?(?=$|\s*(?:;|,|\be\b))/;
  while(body){
    const m=linePattern.exec(body);
    if(!m||lines.length>=12)return null;
    const quantity=/^um(?:a)?$/.test(m[1])?1:Number(m[1]);
    const name=m[3].replace(/\btrufas\b/g,'trufa').replace(/\balfajores\b/g,'alfajor').replace(/\s+de\s+/,' ').replace(/(\d)\s+g\b/g,'$1g');
    const family=FAMILIES.find(f=>normalize(f.label)===name||f.terms.some(term=>term===name));
    const unit=m[2]?.startsWith('bandeja')?'bandeja':'unit';
    if(!family||(unit==='bandeja'&&family.label!=='Alfajor 60g')||(unit==='unit'&&!family.name.includes('TRUFA')&&!family.name.includes('CHOCOIM')))return null;
    if((quantity!==1&&!m[7])||(m[7]==='por unidade'&&unit!=='unit')||(m[7]==='por bandeja'&&unit!=='bandeja'))return null;
    const variantLabel=m[4]?.trim();
    const unitCents=amount(m[5],m[6]),lineTotal=quantity*unitCents;
    if(unitCents<=0||!Number.isSafeInteger(lineTotal)||lines.some(l=>l.productName===family.name))return null;
    lines.push({productName:family.name,label:family.label,unit,quantity,unitCents,totalCents:lineTotal,...(variantLabel?{variantLabel}:{})});
    body=body.slice(m[0].length).trim();
    if(body){
      const separator=/^(?:[;,]\s*(?:e\s+)?|e\s+)/.exec(body);
      if(!separator)return null;
      body=body.slice(separator[0].length).trim();
      if(!body)return null;
    }
  }
  const subtotal=lines.reduce((sum,l)=>sum+l.totalCents,0);
  if(!lines.length||!Number.isSafeInteger(subtotal)||discountCents!==undefined&&discountCents>subtotal||subtotal+(shippingCents??0)-(discountCents??0)!==totalCents)return null;
  return {lines,terms:{totalCents,productsOnly,...(shippingCents!==undefined?{shippingCents}:{}),...(discountCents!==undefined?{discountCents}:{}),...(paymentMethod?{paymentMethod}:{})}};
}

/** Only an actually sent text in the selected conversation, immediately followed
 * by explicit acceptance. Never derive prices from the current table here. */
export function getAcceptedCrmProposalReference(messages:readonly ProposalSourceMessage[],conversationId:string):AcceptedCrmProposalReference|null{
  if(!conversationId||messages.length!==2||messages.some(m=>m.conversation_id!==conversationId||m.message_type!=='text'||!m.content?.trim()||!m.created_at))return null;
  const [previous,last]=messages;
  if(previous.sender!=='agent'||!['crm','mobile','provider','legacy'].includes(previous.source??'')
    ||!['sent','delivered','read'].includes(previous.delivery_status??''))return null;
  const decision=currentCrmProposalDecision(messages.map(m=>({direction:m.direction??'',content:m.content!,createdAt:m.created_at!})));
  if(decision?.kind!=='accepted')return null;
  const result:AcceptedCrmProposalReference={proposalId:previous.id,acceptanceId:last.id,original:decision.previous,accepted:decision.requested,lines:[]};
  const natural=parseNaturalAcceptedProposal(decision.previous);
  if(natural)return {...result,...natural};
  const text=normalize(decision.previous).trim().replace(/^proposta\s*:\s*/,'').replace(/\.\s*$/,'');
  const parts=text.split(/[;\n]+/).map(t=>t.trim()).filter(Boolean);
  const cents=(whole:string,fraction:string)=>Number(whole)*100+Number(fraction);
  const total=/^total(?: dos produtos)?\s*:?\s*r\$\s*(\d{1,9}),(\d{2})$/.exec(parts.pop()??'');
  if(!total||!parts.length||parts.length>12)return result;
  const lines:AcceptedCrmProposalLine[]=[];
  for(const part of parts){
    const m=/^([a-z0-9 ]+):\s*([1-9]\d{0,5})\s+(unidades?|bandejas?)\s+a\s+r\$\s*(\d{1,7}),(\d{2})\s*=\s*r\$\s*(\d{1,9}),(\d{2})$/.exec(part);
    if(!m)return result;
    const family=FAMILIES.find(f=>normalize(f.label)===m[1].trim());
    const unit=m[3].startsWith('unidade')?'unit':'bandeja';
    if(!family||(unit==='bandeja'&&family.label!=='Alfajor 60g')||(unit==='unit'&&!family.name.includes('TRUFA')&&!family.name.includes('CHOCOIM')))return result;
    const quantity=Number(m[2]),unitCents=cents(m[4],m[5]),totalCents=cents(m[6],m[7]);
    if(unitCents<=0||!Number.isSafeInteger(quantity*unitCents)||quantity*unitCents!==totalCents||lines.some(l=>l.productName===family.name))return result;
    lines.push({productName:family.name,label:family.label,unit,quantity,unitCents,totalCents});
  }
  if(lines.reduce((s,l)=>s+l.totalCents,0)!==cents(total[1],total[2]))return result;
  return {...result,lines};
}

/** Recover an accepted proposal before subsequent customer attachments.
 * Keep the original adjacent-pair parser authoritative. Any later text,
 * outbound event or unknown message type may change the agreement: do not
 * silently fall back to an older proposal in those cases.
 * This is a reference for review, never payment or a new commercial fact.
 */
export function findRecentAcceptedCrmProposal(messages:readonly ProposalSourceMessage[],conversationId:string):AcceptedCrmProposalReference|null {
  if(!conversationId||messages.length<2||messages.length>40)return null;
  if(messages.some(m=>m.conversation_id!==conversationId||!m.id||!m.created_at||!Number.isFinite(Date.parse(m.created_at))))return null;
  if(new Set(messages.map(m=>m.id)).size!==messages.length)return null;
  for(let i=1;i<messages.length;i++)if(Date.parse(messages[i].created_at!)<=Date.parse(messages[i-1].created_at!))return null;
  let end=messages.length;
  while(end>2){
    const m=messages[end-1];
    if(m.direction!=='inbound'||m.sender!=='customer'||!['image','document'].includes(m.message_type??''))break;
    // Captions can contain counteroffers or corrections; only absent or
    // explicitly generic attachment placeholders are transparent.
    const caption=normalize(m.content??'').trim();
    if(caption&&!['imagem recebida','documento recebido','[imagem]','[documento]'].includes(caption))break;
    end--;
  }
  const pair=messages.slice(end-2,end);
  if(pair[1].direction!=='inbound'||pair[1].sender!=='customer'||pair[0].direction!=='outbound')return null;
  const age=Date.parse(messages[messages.length-1].created_at!)-Date.parse(pair[0].created_at!);
  if(age>48*3600*1000)return null;
  return getAcceptedCrmProposalReference(pair,conversationId);
}

type ProposalSaleIdentity={id:string;name:string;unit?:string|null;variation_mode?:string|null};
type ProposalSaleVariant={id:string;product_id:string;unit?:string|null;variant_name?:string|null};
type ProposalSalePresentation={product_id:string;variant_id:string|null;is_active:boolean;commercial_unit_label:string;conversion_factor:number;composition_mode?:string};
/** Reuse negotiated quantity/price only after operator selects actual identity.
 * The selected physical unit and presentation must agree with the source. */
export function acceptedProposalSalePatch(line:AcceptedCrmProposalLine,product:ProposalSaleIdentity|undefined,variant:ProposalSaleVariant|undefined,item:{product_id:string;variant_id?:string|null;commercial_quantity:number;commercial_presentation:ProposalSalePresentation|null}){
  if(!product||product.id!==item.product_id||product.name!==line.productName||!Number.isSafeInteger(line.quantity)||line.quantity<=0||!Number.isSafeInteger(line.unitCents)||line.unitCents<=0)return null;
  if(item.variant_id&&(!variant||variant.id!==item.variant_id||variant.product_id!==product.id))return null;
  const p=item.commercial_presentation;
  if(line.variantLabel&&(!variant?.variant_name||normalize(variant.variant_name).trim()!==line.variantLabel||p?.composition_mode==='composite'))return null;
  if(p&&(!p.is_active||p.product_id!==product.id||(p.composition_mode!=='composite'&&p.variant_id!==(item.variant_id??null))))return null;
  if(product.variation_mode==='variacoes_fisicas'&&!variant&&p?.composition_mode!=='composite')return null;
  if(reusableQuoteQuantity({unit:'un',quantity:'1'},variant?.unit||product.unit,null)!==1)return null;
  if(!matchesDirectCommercialUnit(item,line.unit))return null;
  if(line.unit==='unit'&&p?.composition_mode==='composite')return null;
  return {commercial_quantity:line.quantity,quantity:line.quantity,unit_price:line.unitCents/100,_unit_price_text:undefined};
}


type ProposalDraftItem={product_id:string;variant_id?:string|null;quantity:number;commercial_quantity:number;unit_price:number;commercial_presentation:ProposalSalePresentation|null;_unit_price_text?:string};
type ProposalDraftConditions={discount:number;shipping:number;paymentMethod:string;paymentStatus:string};
/** Create editable identities only in an empty form; never guess a flavor or
 * a presentation. A named flavor must resolve uniquely in the active catalog. */
export function prepareAcceptedProposalItems(reference:AcceptedCrmProposalReference,products:ProposalSaleIdentity[],variants:ProposalSaleVariant[]){
  if(!reference.lines.length)return null;
  const items:Array<Omit<ProposalDraftItem,'commercial_presentation'>&{commercial_presentation:null}>=[];
  for(const line of reference.lines){
    const matches=products.filter(p=>p.name===line.productName);
    if(matches.length!==1)return null;
    const product=matches[0];
    const matchingVariants=line.variantLabel?variants.filter(v=>v.product_id===product.id&&v.variant_name&&normalize(v.variant_name).trim()===line.variantLabel):[];
    if(line.variantLabel&&matchingVariants.length!==1)return null;
    const item:Omit<ProposalDraftItem,'commercial_presentation'>&{commercial_presentation:null}={product_id:product.id,variant_id:matchingVariants[0]?.id??null,quantity:line.quantity,commercial_quantity:line.quantity,unit_price:0,commercial_presentation:null};
    const variant=matchingVariants[0];
    // A direct line whose identity is already complete may use the literal price.
    const patch=acceptedProposalSalePatch(line,product,variant,item);
    items.push(patch?{...item,...patch}:item);
  }
  return items;
}

/** Pure preview of a bulk application to the existing sale draft. Every
 * negotiated line must correspond to one selected identity. No writer,
 * default price, shipping-cost inference or receipt-status change. */
export function buildAcceptedProposalDraftPatch<T extends ProposalDraftItem>(
  reference:AcceptedCrmProposalReference,items:readonly T[],products:ProposalSaleIdentity[],variants:ProposalSaleVariant[],conditions:ProposalDraftConditions,
):{ok:true;items:T[];discount?:number;shipping?:number;paymentMethod?:string;negotiatedTotal?:string;subtotalCents:number;totalCents:number}|{ok:false;reason:string}{
  const fail=(reason:string)=>({ok:false as const,reason});
  if(!reference.lines.length||items.length!==reference.lines.length)return fail('Confira uma linha do formulário para cada produto da proposta.');
  const seen=new Set<string>();
  const next:T[]=[];
  for(const item of items){
    const matchingProducts=products.filter(p=>p.id===item.product_id);
    const product=matchingProducts.length===1?matchingProducts[0]:undefined;
    const line=reference.lines.find(l=>l.productName===product?.name);
    if(!line||seen.has(line.productName))return fail('Confira os produtos do formulário: não pode haver linha extra ou duplicada nesta aplicação.');
    const matches=variants.filter(v=>v.id===item.variant_id&&v.product_id===item.product_id);
    const patch=acceptedProposalSalePatch(line,product,matches.length===1?matches[0]:undefined,item);
    if(!patch)return fail('Confira a variante e a apresentação de '+line.label+' antes de aplicar a proposta.');
    seen.add(line.productName);next.push({...item,...patch});
  }
  const subtotalCents=reference.lines.reduce((sum,l)=>sum+l.quantity*l.unitCents,0);
  if(!Number.isSafeInteger(subtotalCents)||reference.lines.some(l=>l.totalCents!==l.quantity*l.unitCents))return fail('Os valores dos itens não conciliam.');
  const cents=(value:number)=>Number.isFinite(value)&&value>=0&&Number.isSafeInteger(Math.round(value*100))?Math.round(value*100):null;
  const terms=reference.terms;
  const shippingCents=terms?.shippingCents??cents(conditions.shipping);
  const discountCents=terms?.discountCents??cents(conditions.discount);
  if(shippingCents===null||discountCents===null||!Number.isSafeInteger(shippingCents)||!Number.isSafeInteger(discountCents)||shippingCents<0||discountCents<0)return fail('Confira frete e desconto do formulário.');
  const totalCents=subtotalCents+shippingCents-discountCents;
  if(!Number.isSafeInteger(totalCents)||totalCents<0)return fail('Confira o total da venda.');
  if(terms&&(terms.productsOnly?subtotalCents:totalCents)!==terms.totalCents)return fail('O total da proposta não coincide com os campos atuais. Confira as condições não informadas antes de aplicar.');
  const method=terms?.paymentMethod;
  const paymentMethod=method==='cartao de credito'||method==='cartao de debito'?'cartao':method;
  if(paymentMethod&&!['pix','dinheiro','cartao','boleto'].includes(paymentMethod))return fail('Confira a forma de pagamento.');
  if(paymentMethod&&conditions.paymentStatus==='pago'&&conditions.paymentMethod!==paymentMethod)return fail('A forma indicada diverge do recebimento informado. Confira o pagamento antes de aplicar.');
  return {ok:true,items:next,subtotalCents,totalCents,
    ...(terms?.discountCents!==undefined?{discount:discountCents/100}:{}),
    ...(terms?.shippingCents!==undefined?{shipping:shippingCents/100}:{}),
    ...(paymentMethod?{paymentMethod}:{}),
    ...(terms&&!terms.productsOnly?{negotiatedTotal:(terms.totalCents/100).toFixed(2)}:{})};
}


export type ProposalReviewRow={label:string;expected:string;actual:string;status:'match'|'difference'|'unverified'};
/** Read-only review of the current draft, independent of the apply action.
 * The same price parser as handleSave is used; no default pricing, mutations
 * or extra save gate. Unknown terms are never represented as agreed zero. */
export function reviewAcceptedProposalDraft(reference:AcceptedCrmProposalReference,items:readonly ProposalDraftItem[],products:ProposalSaleIdentity[],variants:ProposalSaleVariant[],conditions:ProposalDraftConditions){
  const rows:ProposalReviewRow[]=[];
  const add=(label:string,expected:string,actual:string,status:ProposalReviewRow['status'])=>rows.push({label,expected,actual,status});
  const compare=(label:string,expected:string,actual:string)=>add(label,expected,actual,expected===actual?'match':'difference');
  const money=(cents:number)=>currency(cents/100);
  const cents=(value:number)=>Number.isFinite(value)&&value>=0&&Number.isSafeInteger(Math.round(value*100))?Math.round(value*100):null;
  const parsed=items.map(item=>{
    const price=parseBrazilianCurrencyInput(item._unit_price_text??String(item.unit_price??''));
    const quantity=item.commercial_quantity;
    return {item,product:products.find(p=>p.id===item.product_id),variant:variants.find(v=>v.id===item.variant_id&&v.product_id===item.product_id),price:price?.number??null,quantity};
  });
  const usable=reference.lines.length>0;
  if(!usable)add('Composição','Texto original','Sem linhas reconhecidas','unverified');
  const seen=new Set<number>();
  for(const line of reference.lines){
    const matches=parsed.map((p,i)=>({...p,i})).filter(p=>p.product?.name===line.productName);
    if(!matches.length){add(line.label,line.quantity+' '+(line.unit==='unit'?'un.':'bandeja(s)'),'Ausente','difference');continue;}
    for(const m of matches)seen.add(m.i);
    // Split across physical flavors is legitimate if the proposal did not
    // specify a flavor and all selected lines have the same commercial unit.
    const compatible=matches.every(m=>acceptedProposalSalePatch(line,m.product,m.variant,m.item)!==null);
    if(!compatible){
      add(line.label+' · identidade',line.label+(line.variantLabel?' / '+line.variantLabel:'')+' / '+(line.unit==='unit'?'unidade':'bandeja'),'Variante ou apresentação a conferir','difference');
      continue;
    }
    const qty=matches.reduce((sum,m)=>sum+m.quantity,0);
    compare(line.label+' · quantidade',String(line.quantity),String(qty));
    const actualPrices=[...new Set(matches.map(m=>m.price))];
    const priceLabels=actualPrices.map(p=>p===null?'Inválido':currency(p)).join(' / ');
    add(line.label+' · preço unitário',money(line.unitCents),priceLabels,actualPrices.every(p=>p!==null&&Math.abs(p-line.unitCents/100)<1e-9)?'match':'difference');
    if(line.variantLabel)add(line.label+' · sabor',line.variantLabel,matches.map(m=>normalize(m.variant?.variant_name??'')).filter((v,i,a)=>a.indexOf(v)===i).join(' / '),'match');
  }
  if(usable)parsed.forEach((p,i)=>{if(!seen.has(i))add(p.product?.name??'Item não identificado','Não consta na proposta',String(p.quantity)+' no formulário','difference')});
  const subtotal=parsed.every(p=>p.product&&p.price!==null&&Number.isFinite(p.quantity)&&p.quantity>0)?cents(parsed.reduce((sum,p)=>sum+p.quantity*p.price!,0)):null;
  const discount=cents(conditions.discount),shipping=cents(conditions.shipping);
  const terms=reference.terms;
  const expectedSubtotal=reference.lines.reduce((sum,l)=>sum+l.totalCents,0);
  if(usable)add('Subtotal dos produtos',money(expectedSubtotal),subtotal===null?'A conferir':money(subtotal),subtotal===null?'unverified':subtotal===expectedSubtotal?'match':'difference');
  for(const [label,expected,actual] of [['Desconto',terms?.discountCents,discount],['Frete cobrado',terms?.shippingCents,shipping]] as const){
    add(label,expected===undefined?'Não informado':money(expected),actual===null?'A conferir':money(actual),expected===undefined||actual===null?'unverified':expected===actual?'match':'difference');
  }
  const method=terms?.paymentMethod;
  const canonicalMethod=method==='cartao de credito'||method==='cartao de debito'?'cartao':method;
  add('Forma de pagamento',method??'Não informada',conditions.paymentMethod||'Não selecionada',canonicalMethod===undefined?'unverified':canonicalMethod===conditions.paymentMethod?'match':'difference');
  const total=subtotal===null||discount===null||shipping===null?null:Math.max(0,subtotal-discount+shipping);
  const expectedTotal=terms&&!terms.productsOnly?terms.totalCents:undefined;
  add('Total da venda',expectedTotal===undefined?'Não informado como total geral':money(expectedTotal),total===null?'A conferir':money(total),expectedTotal===undefined||total===null?'unverified':expectedTotal===total?'match':'difference');
  return {rows,differences:rows.filter(r=>r.status==='difference').length,unverified:rows.filter(r=>r.status==='unverified').length};
}
