import type { SeparationSourceItem } from '@/lib/orders/separationDisplay';

// Read-only economic projection of a source-authoritative Shopee offer.
// Never writes or rewrites order_items, mapping, stock, or D11 intake payload.
type PhysicalLine = { product_id: string; variant_id: string | null; physical_multiplier: number; position: number };
type Mapping = { id: string; marketplace: string; product_id: string | null; variant_id: string | null;
  physical_multiplier: number | null; components: PhysicalLine[] };
export type CanonicalPresentation = {
  id: string; product_id: string; variant_id: string | null; name: string; commercial_unit_label: string;
  conversion_factor: number; is_active: boolean; composition_mode: 'single' | 'composite';
  components: { product_id: string; variant_id: string | null; quantity: number }[];
};
type Evidence = { mappingId: string; commercialQuantity: number };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const positive = (n: number) => Number.isFinite(n) && n > 0;
const whole = (n: number) => Number.isSafeInteger(n) && n > 0;
const near = (a: number, b: number) => Math.abs(a-b) < 0.000001;
const key = (productId: string, variantId: string | null, factor: number) =>
  JSON.stringify([productId, variantId, factor]);
const sameMultiset = (a: string[], b: string[]) =>
  a.length===b.length && [...a].sort().every((value,i)=>value===[...b].sort()[i]);

function parseItem(item: SeparationSourceItem) {
  if (!item.notes?.startsWith('Shopee Open Platform | ')) return null;
  const values = new Map<string,string>();
  for (const part of item.notes.split(' | ').slice(1)) {
    const at=part.indexOf('=');
    if (at < 0) continue;
    const name=part.slice(0,at), value=part.slice(at+1);
    if (values.has(name)) return null;
    values.set(name,value);
  }
  const mappingId=values.get('mapping_id')??'';
  const commercialQuantity=Number(values.get('commercial_quantity'));
  const factor=Number(values.get('physical_multiplier'));
  const position=Number(values.get('composition_position'));
  if (!UUID.test(mappingId)||!whole(commercialQuantity)||!positive(factor)
    ||!Number.isSafeInteger(position)||position<0
    ||!whole(Number(item.quantity))||!near(Number(item.quantity),commercialQuantity*factor)) return null;
  return {mappingId,commercialQuantity,factor,position,item};
}

// Scope of one complete offer; never merge independent marketplace offers.
export function singleShopeeOfferKey(items: readonly SeparationSourceItem[]): Evidence | null {
  if (!items.length) return null;
  const parsed=items.map(parseItem);
  if (parsed.some(x=>!x)) return null;
  const first=parsed[0]!;
  if (parsed.some(x=>x!.mappingId!==first.mappingId || x!.commercialQuantity!==first.commercialQuantity)
      || new Set(parsed.map(x=>x!.position)).size!==parsed.length) return null;
  return {mappingId:first.mappingId,commercialQuantity:first.commercialQuantity};
}

export type EconomicOfferGroup = {key:string;items:SeparationSourceItem[]};

// Partition only by authoritative identity: a persisted group, an independent
// persisted line, or the original Shopee mapping. No grouping by name or mass.
// Malformed/mixed provenance cannot safely prove independent groups.
export function partitionEconomicOffers(
  items:readonly SeparationSourceItem[], channel:string|null|undefined,
):EconomicOfferGroup[]|null {
  if(!items.length || items.some(i=>!i.id) || new Set(items.map(i=>i.id)).size!==items.length)return null;
  const persisted=items.every(i=>!!i.commercial_presentation_id);
  const legacy=channel==='shopee'&&items.every(i=>!i.commercial_presentation_id&&!i.commercial_group_id);
  if(!persisted&&!legacy)return null;
  const groups=new Map<string,SeparationSourceItem[]>();
  for(const item of items){
    const evidence=legacy?parseItem(item):null;
    if(legacy&&!evidence)return null;
    const key=persisted
      ? item.commercial_group_id?'group:'+item.commercial_group_id:'line:'+item.id
      : 'mapping:'+evidence!.mappingId;
    const rows=groups.get(key)??[];
    rows.push(item);groups.set(key,rows);
  }
  // Repeated positions or quantity inconsistency remain within the same group;
  // the existing exact verifier will reject that group instead of guessing.
  return [...groups].map(([key,items])=>({key,items}));
}

export type OfferB2Summary={amount:number|null;known:number|null};
export function summarizeOfferB2(groups:readonly (OfferB2Summary|null|undefined)[]):OfferB2Summary {
  const known=groups.filter(g=>g?.known!=null).map(g=>g!.known!);
  const complete=groups.length>0&&groups.every(g=>g?.amount!=null);
  const round=(n:number)=>Math.round((n+Number.EPSILON)*1_000_000)/1_000_000;
  return {known:known.length?round(known.reduce((a,b)=>a+b,0)):null,
    amount:complete?round(groups.reduce((a,g)=>a+g!.amount!,0)):null};
}

export function resolveShopeeOfferPresentation(
  items: readonly SeparationSourceItem[], mapping: Mapping,
  presentations: readonly CanonicalPresentation[],
): { status:'matched'; presentation: CanonicalPresentation; items: SeparationSourceItem[]; mappingId: string }
 | { status:'pending'; reason:string } {
  const identity=singleShopeeOfferKey(items);
  if (!identity || mapping?.marketplace!=='shopee' || mapping.id!==identity.mappingId)
    return {status:'pending',reason:'Origem comercial sem oferta única canônica comprovada.'};
  const lines=items.map(parseItem);
  const source=mapping.components?.length?mapping.components:[
    {product_id:mapping.product_id??'',variant_id:mapping.variant_id,physical_multiplier:Number(mapping.physical_multiplier),position:0},
  ];
  if (!source.length || source.length!==lines.length || source.some(c=>!c.product_id||!positive(Number(c.physical_multiplier)))
    || new Set(source.map(c=>c.position)).size!==source.length) return {status:'pending',reason:'Composição física do mapping incompleta.'};
  const physicalMatch=source.every(c=>lines.some(x=>x!.position===Number(c.position)
    && x!.item.product_id===c.product_id
    && (x!.item.variant_id??null)===(c.variant_id??null)
    && near(x!.factor,Number(c.physical_multiplier))));
  if(!physicalMatch) return {status:'pending',reason:'Pedido diverge da composição do mapping canônico.'};

  const fingerprint=source.map(c=>key(c.product_id,c.variant_id,Number(c.physical_multiplier)));
  const productId=source[0].product_id;
  if(source.some(c=>c.product_id!==productId))return {status:'pending',reason:'Composição de produtos diferentes fora do piloto econômico.'};
  const candidates=presentations.filter(p=>{
    if(p.is_active!==true || p.product_id!==productId || !positive(Number(p.conversion_factor)))return false;
    if(source.length===1&&p.composition_mode==='single'){
      return (p.variant_id??null)===(source[0].variant_id??null)
        && near(Number(p.conversion_factor),Number(source[0].physical_multiplier));
    }
    // A composite kit may occupy a single physical line (e.g. two identical
    // closed 1kg packs). The full component vector, not the line count,
    // proves the commercial grain. An unproven variant must stay pending.
    return p.composition_mode==='composite' && p.variant_id===null && source.every(c=>!!c.variant_id)
      && near(Number(p.conversion_factor),source.reduce((n,c)=>n+Number(c.physical_multiplier),0))
      && sameMultiset(fingerprint,p.components.map(c=>key(c.product_id,c.variant_id,Number(c.quantity))));
  });
  if(candidates.length!==1) return {status:'pending',reason:candidates.length===0?'Apresentação canônica correspondente não encontrada.':'Múltiplas apresentações equivalentes: requer confirmação.'};
  const presentation=candidates[0];
  if(!presentation.commercial_unit_label?.trim())return {status:'pending',reason:'Apresentação sem unidade comercial comprovada.'};
  return {status:'matched',mappingId:mapping.id,presentation,items:items.map((item,index)=>{
    const line=lines[index]!;
    const unit=(item.variant as {unit?:string|null}|null|undefined)?.unit??item.product?.unit??null;
    return {...item,
      commercial_presentation_id:presentation.id,
      commercial_presentation_name:presentation.name,
      commercial_unit_label:presentation.commercial_unit_label,
      commercial_quantity:identity.commercialQuantity,
      commercial_conversion_factor:source.length===1?Number(presentation.conversion_factor):line.factor,
      ...(presentation.composition_mode==='composite'?{commercial_group_id:'shopee-mapping:'+mapping.id}:{}),
      physical_unit_label:unit,
    };
  })};
}
