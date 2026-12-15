/**
 * Operações — fonte canônica de precificação comercial para venda direta.
 * Reutiliza exclusivamente products.attributes.crm_direct_whatsapp_price_table.
 * Nenhuma condição especial é presumida: ela só poderá entrar por fonte
 * aprovada, com escopo e vigência próprios, em evolução posterior.
 */
export type DirectCommercialUnit = 'unit' | 'bandeja';
export type DirectPriceTier = {
  level: string; min_qty: number; max_qty: number | null; price_brl: number;
};
export type DirectPriceTable = {
  version: number; channel: string; valid_from: string; valid_until: string | null;
  approved_on: string; unit: DirectCommercialUnit; prices: DirectPriceTier[];
};
export type DirectCommercialRow = {
  name: string; is_active: boolean; deleted_at?: string | null;
  attributes?: { crm_direct_whatsapp_price_table?: DirectPriceTable } | null;
};
export type CommercialLineForPricing = {
  product_id: string; commercial_quantity: number;
  commercial_presentation: {
    commercial_unit_label: string; conversion_factor: number;
  } | null;
};
export type DirectPriceReference = {
  source: 'products.attributes.crm_direct_whatsapp_price_table';
  channel: 'whatsapp_direto'; productName: string;
  unit: DirectCommercialUnit; quantity: number; tier: string; unitPrice: number;
  validFrom: string; validUntil: string | null; requiresConfirmation: boolean;
};
export const DIRECT_COMMERCIAL_SOURCE =
  'products.attributes.crm_direct_whatsapp_price_table' as const;

/** Vigência comercial no calendário operacional brasileiro, não na virada UTC. */
export function directCommercialDate(now=new Date()):string{
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const value=(type:string)=>parts.find(p=>p.type===type)?.value??'';
  return value('year')+'-'+value('month')+'-'+value('day');
}

export function validateDirectPriceTable(
  table: DirectPriceTable | undefined, quantity: number, today: string,
): DirectPriceTier | null {
  if (!table || table.version !== 1 || table.channel !== 'whatsapp_direto'
    || !['unit', 'bandeja'].includes(table.unit)
    || !/^\d{4}-\d{2}-\d{2}$/.test(table.valid_from)
    || table.valid_from > today
    || (table.valid_until !== null && (
      !/^\d{4}-\d{2}-\d{2}$/.test(table.valid_until) || table.valid_until < today))
    || !Array.isArray(table.prices) || table.prices.length !== 6
    || !Number.isSafeInteger(quantity) || quantity < 1) return null;
  const sorted = [...table.prices].sort((a,b) => a.min_qty - b.min_qty);
  if (sorted[0].min_qty !== 1 || sorted[5].max_qty !== null) return null;
  for (let i=0;i<sorted.length;i++) {
    const tier = sorted[i];
    if (!Number.isSafeInteger(tier.min_qty) || tier.min_qty < 1
      || !Number.isFinite(tier.price_brl) || tier.price_brl <= 0
      || (tier.max_qty !== null && (!Number.isSafeInteger(tier.max_qty)
        || tier.max_qty < tier.min_qty))
      || (i>0 && sorted[i-1].max_qty !== tier.min_qty-1)) return null;
  }
  return sorted.find(tier => quantity >= tier.min_qty
    && (tier.max_qty === null || quantity <= tier.max_qty)) ?? null;
}

export function resolveDirectPriceReference(
  rows: DirectCommercialRow[], productName: string, commercialQuantity: number,
  today = directCommercialDate(),
): DirectPriceReference | null {
  const matches = rows.filter(row => row.name === productName && row.is_active && !row.deleted_at);
  if (matches.length !== 1) return null;
  const table = matches[0].attributes?.crm_direct_whatsapp_price_table;
  const tier = validateDirectPriceTable(table, commercialQuantity, today);
  if (!tier || !table) return null;
  return {
    source: DIRECT_COMMERCIAL_SOURCE,
    channel: 'whatsapp_direto', productName, unit: table.unit,
    quantity: commercialQuantity, tier: tier.level, unitPrice: tier.price_brl,
    validFrom: table.valid_from, validUntil: table.valid_until,
    requiresConfirmation: false,
  };
}

export function matchesDirectCommercialUnit(
  item: CommercialLineForPricing, unit: DirectCommercialUnit,
): boolean {
  const presentation = item.commercial_presentation;
  if (unit === 'bandeja') {
    return presentation?.commercial_unit_label === 'bandeja'
      && Number(presentation.conversion_factor) === 18;
  }
  return presentation === null || (presentation.commercial_unit_label === 'un'
    && Number(presentation.conversion_factor) === 1);
}

/** Approved by the owner on 2026-12-14 for direct WhatsApp sales.
 * Explicit product/label/factor scope from the reconciled catalogue (74
 * candidate presentations). No extrapolation to other packs or families.
 * The original exact-unit predicate remains available to existing callers.
 */
export function directPricingMultiplier(productName:string,presentation:CommercialLineForPricing['commercial_presentation'],unit:DirectCommercialUnit):number|null{
 if(matchesDirectCommercialUnit({product_id:'',commercial_quantity:1,commercial_presentation:presentation},unit))return 1;
 if(!presentation)return null;
 const n=Number(presentation.conversion_factor),label=presentation.commercial_unit_label;
 if(!Number.isSafeInteger(n)||n<=0)return null;
 if(productName==='ALFAJOR ARTESANAL 60G DOCE DE LEITE'&&unit==='bandeja'&&label==='kit'&&[36,72,504].includes(n))return n/18;
 if(unit!=='unit')return null;
 if(productName==='TRUFA ARTESANAL 30G'&&label==='kit'&&[8,30,60,120,720].includes(n))return n;
 if(productName==='TRUFA ARTESANAL 40G'&&label==='kit'&&[7,30,60,120,720].includes(n))return n;
 if(productName==='CHOCOIM ARTESANAL 34G AMENDOIM - EMBALAGEM FLOWPACK'&&(
  label==='kit'&&[8,40,80].includes(n)||label==='bandeja'&&n===20||label==='caixa'&&n===560))return n;
 return null;
}
export function directPresentationPriceCents(basePrice:number,multiplier:number):number|null{
 const base=Math.round(basePrice*100),total=base*multiplier;
 return Number.isSafeInteger(base)&&base>0&&Math.abs(basePrice*100-base)<=1e-7&&Number.isSafeInteger(multiplier)&&multiplier>0&&Number.isSafeInteger(total)?total:null;
}
export type DirectSalePriceAdvice=DirectPriceReference&{presentationUnitPrice:number;equivalentUnitsPerPresentation:number};
/** Aggregate only eligible lines of the same product in the table's base
 * unit. Return both base price and presentation price. Never overwrite prices. */
export function resolveDirectSalePriceAdvice(
 rows:DirectCommercialRow[],product:{id:string;name:string},
 current:CommercialLineForPricing,lines:CommercialLineForPricing[],
 today=directCommercialDate(),
):DirectSalePriceAdvice|null{
 if(current.product_id!==product.id)return null;
 const matches=rows.filter(x=>x.name===product.name&&x.is_active&&!x.deleted_at);
 if(matches.length!==1)return null;
 const unit=matches[0].attributes?.crm_direct_whatsapp_price_table?.unit;
 if(unit!=='unit'&&unit!=='bandeja')return null;
 const multiplier=directPricingMultiplier(product.name,current.commercial_presentation,unit);
 if(multiplier===null||!Number.isSafeInteger(current.commercial_quantity)||current.commercial_quantity<1)return null;
 let quantity=0;
 for(const line of lines){
  if(line.product_id!==product.id)continue;
  const m=directPricingMultiplier(product.name,line.commercial_presentation,unit);
  if(m===null)continue;
  if(!Number.isSafeInteger(line.commercial_quantity)||line.commercial_quantity<1)return null;
  quantity+=line.commercial_quantity*m;
  if(!Number.isSafeInteger(quantity))return null;
 }
 if(quantity<current.commercial_quantity*multiplier)return null;
 const ref=resolveDirectPriceReference(rows,product.name,quantity,today);
 if(!ref)return null;
 const cents=directPresentationPriceCents(ref.unitPrice,multiplier);
 if(cents===null||!Number.isSafeInteger(cents*current.commercial_quantity))return null;
 return {...ref,presentationUnitPrice:cents/100,equivalentUnitsPerPresentation:multiplier};
}

/**
 * Customer-specific prices are NOT registered by this module.
 * This discriminant avoids treating an unknown customer as an approved special.
 */
export type SpecialPriceDecision =
  | { kind: 'not_configured' }
  | { kind: 'approved'; unitPrice: number; sourceId: string; validFrom: string; validUntil: string | null };
export function resolveUnconfiguredSpecialCondition(): SpecialPriceDecision {
  return { kind: 'not_configured' };
}
