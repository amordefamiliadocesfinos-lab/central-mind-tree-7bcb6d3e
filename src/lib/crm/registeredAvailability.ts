import { supabase } from '@/integrations/supabase/client';
import { isFinishedAvailabilityProduct, projectRegisteredAvailability, type AvailabilityProduct, type AvailabilityVariant, type AvailabilitySnapshot } from '@/lib/operations/registeredAvailability';
import { normalizeSaleSearch } from './saleProductSearch';

export type AvailabilityLookupResult = {reply:string|null;reason:string};
export type AvailabilityReader = {
  catalog:()=>Promise<AvailabilityProduct[]>;
  variants:(productId:string)=>Promise<AvailabilityVariant[]>;
  snapshot:(productId:string)=>Promise<AvailabilitySnapshot>;
};
const normalize=(s:string)=>normalizeSaleSearch(s).replace(/\btrufas\b/g,'trufa').replace(/\balfajores\b/g,'alfajor').replace(/\bartesanais\b/g,'artesanal').replace(/\b(\d+)\s*g\b/g,'$1g');
const words=(s:string)=>normalize(s).replace(/[^a-z0-9]+/g,' ').trim();
const contains=(haystack:string,needle:string)=>Boolean(needle)&&(' '+haystack+' ').includes(' '+needle+' ');
const reason=(message:string):AvailabilityLookupResult=>({reply:null,reason:message});
/** Match live catalog identities. Linguistic aliases do not define the catalog.
 * Ambiguous lines/weights, variant substitutions and packaging are never inferred.
 */
export function resolveAvailabilityProduct(products:AvailabilityProduct[],question:string):AvailabilityProduct[] {
  const text=words(question);
  const active=products.filter(isFinishedAvailabilityProduct);
  const familyKey=(p:AvailabilityProduct)=>{
    const name=words(p.name);
    return name.startsWith('pe de moca ')?'pe de moca':name.startsWith('ovo de pascoa')?'ovo de pascoa':name.split(' ')[0];
  };
  const exact=active.filter(p=>contains(text,words(p.name))||contains(text,words(p.sku)));
  const named=active.filter(p=>contains(text,familyKey(p)));
  const mentioned=[...new Map([...exact,...named].map(p=>[p.id,p])).values()];
  if(new Set(mentioned.map(familyKey)).size>1)return mentioned;
  const requestedWeights=[...new Set(text.match(/\b\d+g\b/g)??[])];
  const candidates=named.filter(p=>{
    const name=words(p.name);
    if(requestedWeights.length&&!requestedWeights.some(w=>contains(name,w)))return false;
    if(contains(text,'doce essencia')&&!contains(name,'doce essencia'))return false;
    if(contains(text,'artesanal')&&!contains(name,'artesanal'))return false;
    return true;
  });
  if(exact.length===1&&requestedWeights.length<=1&&candidates.every(p=>familyKey(p)===familyKey(exact[0])))return exact;
  return [...new Map([...exact,...candidates].map(p=>[p.id,p])).values()];
}
function requestedPieces(question:string):number|null {
  const text=normalize(question);
  // Do not interpret a package, grams, fractional or separated thousands as pieces.
  if(/\b(?:caixas?|kits?|bandejas?|pacotes?|displays?|sacos?|kg|quilos?|duzias?)\b|\d[.,]\d/.test(text))return null;
  const matches=[...text.matchAll(/\b(\d{1,6})\s*(?:unidades?|un|trufa|alfajor|chocoim|caseirinho|torrao|pe de moca)\b/g)];
  const qty=matches.length===1?Number(matches[0][1]):NaN;
  return Number.isSafeInteger(qty)&&qty>0?qty:null;
}
/** Read fresh sources for every request. No writes, reservation, forecast or free model generation. */
export async function prepareRegisteredAvailability(question:string,reader:AvailabilityReader):Promise<AvailabilityLookupResult|null> {
  try{
    const text=words(question);
    if(/\b(?:caixas?|kits?|bandejas?|pacotes?|displays?|sacos?|kg|quilos?|duzias?)\b/.test(text))return reason('A disponibilidade desta apresentação exige conferir a composição comercial oficial; nenhuma conversão presumida.');
    const products=resolveAvailabilityProduct(await reader.catalog(),question);
    if(!products.length)return null;
    if(/\b(?:quais|quais os|quais as)\s+(?:sabores|coberturas)\b/.test(text)&&!/\b\d{1,6}\s*(?:unidades?|un|trufa|alfajor|chocoim)\b/.test(text)){
      const descriptions=await Promise.all(products.map(async p=>{
        const variants=(await reader.variants(p.id)).filter(v=>v.product_id===p.id&&v.is_active===true);
        if(p.variation_mode!=='variacoes_fisicas'||!variants.length||new Set(variants.map(v=>v.id)).size!==variants.length||variants.some(v=>!v.variant_name.trim()))throw Error('catalog identity incomplete');
        return p.name+': '+variants.map(v=>v.variant_name).join(', ');
      }));
      return {reply:'No cadastro atual constam estas opções: '+descriptions.join('; ')+'. Preciso conferir quais estão disponíveis no momento.',reason:'Variantes ativas consultadas no cadastro oficial. A lista não comprova estoque; escolha a identidade e quantidade para conferir o saldo.'};
    }
    if(products.length!==1)return reason('Produto não identificado de forma única. Confira no cadastro: '+products.map(p=>p.name).join('; ')+'.');
    const product=products[0];
    const registeredVariants=(await reader.variants(product.id)).filter(v=>v.product_id===product.id);
    const variants=registeredVariants.filter(v=>v.is_active===true);
    let variant:AvailabilityVariant|null=null;
    if(product.variation_mode==='variacoes_fisicas'){
      const matches=registeredVariants.filter(v=>contains(text,words(v.variant_name))||contains(text,words(v.sku)));
      if(matches.length!==1||matches[0].is_active!==true){
        return reason('Confira a variante de '+product.name+'. Variantes ativas no cadastro: '+(variants.map(v=>v.variant_name).join(', ')||'nenhuma')+'. Catálogo não comprova disponibilidade.');
      }
      variant=matches[0];
    }else if(product.variation_mode!=='sem_variacao'||variants.length)return reason('Identidade física não reconciliada.');
    const label=product.name+(variant?' — '+variant.variant_name:'');
    const value=projectRegisteredAvailability(product,variant,await reader.snapshot(product.id));
    if(value.kind==='unknown')return reason(label+': '+value.reason+' Confira o estoque oficial.');
    const detail=label+' · leitura '+value.readAt+' · saldo físico registrado '+value.physical+' un. · demanda pendente (regra MRP) '+value.committed+' un. · saldo após demanda '+value.planningBalance+' un. · última atualização de saldo '+(value.latestBalanceAt??'não informada')+'.';
    if(value.openIncidents)return reason(detail+' Existem ocorrências abertas de falta associadas à identidade. Conferir com Operações; não assumir disponibilidade.');
    const qty=requestedPieces(question);
    if(qty===null)return reason(detail+' Confirme a quantidade física solicitada. Leitura consultiva, não reserva.');
    const reply=value.planningBalance>=qty
      ? 'O saldo registrado neste momento comporta as '+qty+' unidades solicitadas de '+label+'. Vou confirmar a disponibilidade antes de reservar.'
      : 'Para as '+qty+' unidades solicitadas de '+label+', preciso conferir a reposição e a disponibilidade antes de confirmar o atendimento.';
    return {reply,reason:detail+' Leitura consultiva, sujeita a mudança e conferência antes do compromisso; não reserva nem prazo.'};
  }catch{return reason('Não foi possível consultar integralmente as fontes oficiais de disponibilidade. Não presumir estoque zero nem disponibilidade.');}
}
// Paginated reads under the existing authenticated role/RLS, with a complete count.
// Separate reads are observational, not an atomic reservation/ATP snapshot.
const db=supabase as any;
async function allRows<T>(query:()=>any):Promise<T[]> {
  const rows:T[]=[];let expected:number|null=null;
  const ids=new Set<string>();
  for(let start=0;start<10000;start+=200){
    const {data,error,count}=await query().order('id',{ascending:true}).range(start,start+199);
    if(error||!Array.isArray(data)||!Number.isSafeInteger(count)||count<0)throw Error('incomplete canonical read');
    if(expected===null)expected=count;
    if(expected!==count)throw Error('source changed during pagination');
    for(const row of data){if(!row.id||ids.has(row.id))throw Error('duplicate identity');ids.add(row.id);rows.push(row);}
    if(rows.length===expected)return rows;
    if(data.length!==200||rows.length>expected)throw Error('partial canonical read');
  }
  throw Error('canonical read exceeded bound');
}
/** Catalog-only read: no demand/stock access or claim of availability. */
export async function lookupRegisteredCatalogOptions(question:string):Promise<string|null>{
  const products=await allRows<AvailabilityProduct>(()=>db.from('products').select('id,name,sku,unit,variation_mode,is_active,deleted_at,category,is_manufactured,is_intermediate',{count:'exact'}).eq('is_active',true).is('deleted_at',null).eq('category','Doces').eq('is_manufactured',true).eq('is_intermediate',false));
  const matches=resolveAvailabilityProduct(products,question);
  if(!matches.length)return null;
  const descriptions=await Promise.all(matches.map(async p=>{
    if(p.variation_mode!=='variacoes_fisicas')return null;
    const variants=await allRows<AvailabilityVariant>(()=>db.from('product_variants').select('id,product_id,variant_name,sku,unit,is_active',{count:'exact'}).eq('product_id',p.id).eq('is_active',true));
    if(!variants.length||variants.some(v=>!v.variant_name.trim()))return null;
    return p.name+': '+variants.map(v=>v.variant_name).join(', ');
  }));
  const text=descriptions.filter(Boolean).join('; ');
  return text?'Opções cadastradas atualmente: '+text+'. A disponibilidade de cada opção precisa ser confirmada.':null;
}
export const lookupRegisteredAvailability=async(question:string):Promise<AvailabilityLookupResult|null>=>{
  const reader:AvailabilityReader={
    catalog:async()=>{
      const {data:role,error}=await db.rpc('current_app_user_role');
      // Exact roles from the existing Operational users can read orders policy.
      if(error||!['Administrador','VENDA','LIDER PRODUÇÃO'].includes(role))throw Error('incomplete demand visibility');
      return allRows(()=>db.from('products').select('id,name,sku,unit,variation_mode,is_active,deleted_at,category,is_manufactured,is_intermediate',{count:'exact'}).eq('is_active',true).is('deleted_at',null).eq('category','Doces').eq('is_manufactured',true).eq('is_intermediate',false));
    },
    variants:productId=>allRows(()=>db.from('product_variants').select('id,product_id,variant_name,sku,unit,is_active',{count:'exact'}).eq('product_id',productId)),
    snapshot:async(productId)=>{
      const [balances,demand,incidents]=await Promise.all([
        allRows<AvailabilitySnapshot['balances'][number]>(()=>db.from('inventory').select('id,product_id,variant_id,quantity,updated_at',{count:'exact'}).eq('product_id',productId)),
        allRows<AvailabilitySnapshot['demand'][number]>(()=>db.from('order_items').select('id,product_id,variant_id,quantity,order:orders!inner(status,operational_status,deleted_at)',{count:'exact'}).eq('product_id',productId).is('order.deleted_at',null)),
        allRows<AvailabilitySnapshot['incidents'][number]>(()=>db.from('operational_incidents').select('id,product_id,variant_id',{count:'exact'}).eq('product_id',productId).in('status',['open','in_review']).eq('incident_type','stock_shortage')),
      ]);
      return {balances,demand,incidents,readAt:new Date().toISOString()};
    },
  };
  return prepareRegisteredAvailability(question,reader);
};
