import { supabase } from '@/integrations/supabase/client';
import { isFinishedAvailabilityProduct, projectRegisteredAvailability, type AvailabilityProduct, type AvailabilityVariant, type AvailabilitySnapshot } from '@/lib/operations/registeredAvailability';
import { normalizeSaleSearch, matchesSaleProduct } from './saleProductSearch';
import { expandCommercialOrderItem, getDefaultCommercialUnitPrice, isSaleVariantAllowed, isGlucodryGD2, isChocolateCB3, isAmendoimAM3, GLUCODRY_PRODUCT_ID, CHOCOLATE_BASE_PRODUCT_ID, AMENDOIM_TORRADO_PRODUCT_ID } from '@/lib/orders/commercialOrderItem';
import { getPhysicalIdentityUnit } from '@/lib/productVariants';
import { validatePhysicalIdentity } from '@/lib/products/physicalIdentity';
import { observeProductionPlan, type ProductionPlanningOrder, type ProductionPlanSnapshot, type ProductionPlanObservation } from '@/lib/operations/programmedProduction';
import { directCommercialDate, directPricingMultiplier, directPresentationPriceCents, resolveDirectPriceReference } from '@/lib/operations/commercialPricing';
import { boundedBudgetCandidates, describeRegisteredDirectPrice, readOfficialWhatsappPriceRows, type CrmCommercialPriceRow, type PricePresentation } from './commercialPriceContext';
import { isCrmProductionQuestion, isCrmShortCatalogAvailabilityQuestion } from './dynamicLiveData';

export type AvailabilityLookupResult = {reply:string|null;reason:string};
export type AvailabilityReader = {
  catalog:()=>Promise<AvailabilityProduct[]>;
  variants:(productId:string)=>Promise<AvailabilityVariant[]>;
  snapshot:(productId:string)=>Promise<AvailabilitySnapshot>;
  production?:(productId:string,variantId:string|null)=>Promise<ProductionPlanSnapshot>;
  presentations?:()=>Promise<BiscuitPresentation[]>;
  components?:(presentationId:string)=>Promise<CatalogComponent[]>;
  priceRows?:()=>Promise<CrmCommercialPriceRow[]>;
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
/** Read fresh sources. Production plan is consultative, not a capacity/ETA promise. No writes. */
export async function prepareRegisteredAvailability(question:string,reader:AvailabilityReader):Promise<AvailabilityLookupResult|null> {
  try{
    const mix=parseRegisteredPresentationMixQuestion(question);
    if(mix)return await prepareRegisteredPresentationMix(mix,reader);
    if(/^orcamento com producao programada\b/.test(normalizeSaleSearch(question)))return reason('Informe o orçamento de produtos e os dois nomes exatos das apresentações; nenhuma projeção presumida.');
    const explicitPresentation=parseNaturalAlfajorPresentationQuestion(question)??parseRegisteredPresentationProposalQuestion(question)??parseRegisteredPresentationProductionQuestion(question)??parseRegisteredPresentationBudgetQuestion(question)??parseRegisteredPresentationPriceQuestion(question)??parseRegisteredPresentationStockQuestion(question);
    if(explicitPresentation)return await prepareRegisteredPresentationAvailability(explicitPresentation,reader);
    if(/^(?:proposta|preparar proposta)\b/.test(normalizeSaleSearch(question)))return reason('Confira o nome exato da apresentação e a quantidade comercial inteira positiva; nenhum rascunho presumido.');
    if(/^producao programada\b/.test(normalizeSaleSearch(question))&&/\bapresentacao\b/.test(normalizeSaleSearch(question)))return reason('Informe a quantidade comercial inteira positiva e o nome exato da apresentação para consultar a programação. Nenhuma projeção presumida.');
    if(/^(?:estoque|disponibilidade)\b/.test(normalizeSaleSearch(question))&&/\bapresentacao\b/.test(normalizeSaleSearch(question)))return reason('Informe o nome exato da apresentação e, se houver, a quantidade comercial inteira positiva. Nenhuma conversão presumida.');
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
      // A short availability question without variant or quantity is not a
      // reservation. Show each active identity separately to the operator.
      // Reuse one canonical snapshot; never combine balances or select a variant.
      if(matches.length===0&&isCrmShortCatalogAvailabilityQuestion(question)
        &&variants.length>0&&new Set(registeredVariants.map(v=>v.id)).size===registeredVariants.length
        &&variants.every(v=>Boolean(v.variant_name.trim()))
        &&new Set(variants.map(v=>words(v.variant_name))).size===variants.length){
        const snapshot=await reader.snapshot(product.id);
        const observations=variants.map(v=>{
          const value=projectRegisteredAvailability(product,v,snapshot);
          if(value.kind==='unknown')return v.variant_name+': saldo não confirmado ('+value.reason+')';
          return v.variant_name+': saldo físico registrado '+value.physical+' un., demanda pendente '+value.committed+' un., saldo após demanda '+value.planningBalance+' un., última atualização '+(value.latestBalanceAt??'não informada')+(value.openIncidents?', ocorrência de falta em aberto':'');
        });
        return {
          reply:'Qual opção você prefere: '+variants.map(v=>v.variant_name).join(' ou ')+'? Qual quantidade você precisa? Vou conferir a disponibilidade.',
          reason:product.name+' · leitura '+snapshot.readAt+' · '+observations.join('; ')+'. Informe a variante e a quantidade antes de confirmar a disponibilidade. Saldos separados; leitura consultiva, sem reserva ou promessa de atendimento.',
        };
      }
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
    const future=isCrmProductionQuestion(question);
    const shortage=Math.max(0,qty-value.planningBalance);
    if((future||shortage>0)&&reader.production){
      let plan:ProductionPlanObservation;
      try{plan=observeProductionPlan(product.id,variant?.id??null,await reader.production(product.id,variant?.id??null),directCommercialDate());}
      catch{plan={kind:'unknown',reason:'Não foi possível consultar a programação oficial.'};}
      if(plan.kind==='unknown')return {reply:'Vou conferir a programação de produção e a disponibilidade de '+label+' antes de confirmar o atendimento e o prazo.',reason:detail+' '+plan.reason+' Capacidade futura não confirmada.'};
      const projected=value.planningBalance+plan.programmed;
      const planningDetail=' · programação lida '+plan.readAt+' · saldo restante das OPs '+plan.programmed+' un. (com data vigente '+plan.scheduled+', data vencida '+plan.overdue+', sem data '+plan.undated+') · datas de programação '+(plan.scheduledDates.join(', ')||'nenhuma')+' · saldo projetado após demanda '+projected+' un. · necessidade adicional imediata '+shortage+' un. · componentes cadastrados '+plan.componentCount+'.';
      const answer=shortage===0
        ? 'O saldo registrado comporta as '+qty+' unidades de '+label+'. Vou confirmar a disponibilidade e o prazo antes de assumir o compromisso.'
        : plan.scheduled>0&&value.planningBalance+plan.scheduled>=qty
          ? 'Há produção programada para '+label+'. O volume planejado pode cobrir a quantidade solicitada, mas não confirma atendimento na data desejada. Vou conferir a execução e o prazo antes de assumir o compromisso.'
          : 'Para as '+qty+' unidades de '+label+', preciso conferir a programação de reposição e a capacidade de produção antes de confirmar o prazo.';
      return {reply:answer,reason:detail+planningDetail+' Planejamento não é estoque, reserva ou prazo confirmado. '+(plan.componentCount===0?'Sem componentes cadastrados para esta identidade. ':'Componentes cadastrados não comprovam disponibilidade de insumos. ')+'Capacidade produtiva não calculada.'};
    }
    if(future)return reason(detail+' Consulte a programação oficial antes de confirmar produção ou prazo.');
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
type BiscuitPresentation={id:string;product_id:string;variant_id:string|null;name:string;commercial_unit_label:string;conversion_factor:number|string;composition_mode:string;is_active:boolean};
type BiscuitCatalogReader={catalog:()=>Promise<AvailabilityProduct[]>;variants:(id:string)=>Promise<AvailabilityVariant[]>;presentations:(id:string)=>Promise<BiscuitPresentation[]>};
/** Commercially registered input, not the finished sweet or internal raw stock.
 * Read only the active master and its explicit single-variant sale presentations.
 */
export async function prepareRegisteredBiscuitOptions(reader:BiscuitCatalogReader):Promise<AvailabilityLookupResult>{
  const unavailable=()=>reason('Não foi possível confirmar as apresentações comerciais do biscoito para alfajor. Confira o cadastro oficial; não utilizar preço ou estoque do alfajor pronto.');
  try{
    const products=(await reader.catalog()).filter(p=>p.is_active&&!p.deleted_at&&p.name==='BISCOITO PARA ALFAJOR'&&p.category==='MATÉRIA PRIMA'&&!p.is_intermediate&&p.variation_mode==='variacoes_fisicas');
    if(products.length!==1)return unavailable();
    const product=products[0];
    const [allVariants,allPresentations]=await Promise.all([reader.variants(product.id),reader.presentations(product.id)]);
    const variants=allVariants.filter(v=>v.product_id===product.id&&v.is_active);
    const presentations=allPresentations.filter(p=>p.product_id===product.id&&p.is_active);
    if(!variants.length||!presentations.length||new Set(variants.map(v=>v.id)).size!==variants.length||new Set(presentations.map(p=>p.id)).size!==presentations.length)return unavailable();
    const descriptions:string[]=[];
    for(const p of presentations){
      const v=variants.find(v=>v.id===p.variant_id);
      const conversion=Number(p.conversion_factor);
      if(!v||!v.variant_name.trim()||!p.name.trim()||!p.commercial_unit_label.trim()||p.composition_mode!=='single'||!Number.isSafeInteger(conversion)||conversion<=0)return unavailable();
      descriptions.push(v.variant_name+' — '+p.name);
    }
    if(new Set(descriptions).size!==descriptions.length)return unavailable();
    return {reply:'Olá! Trabalhamos com biscoito para alfajor nas seguintes apresentações cadastradas: '+descriptions.join('; ')+'. Qual opção e quantidade você procura? Vou conferir a disponibilidade e os valores.',reason:'BISCOITO PARA ALFAJOR · apresentações comerciais ativas e variantes vinculadas: '+descriptions.join('; ')+'. Cadastro comercial, não comprovação de saldo, preço ou frete. Preserve a localização já informada; não pedir novamente a cidade. Não substituir pelo alfajor pronto.'};
  }catch{return unavailable();}
}
export async function lookupRegisteredBiscuitOptions():Promise<AvailabilityLookupResult>{
  return prepareRegisteredBiscuitOptions({
    catalog:()=>allRows(()=>db.from('products').select('id,name,sku,unit,variation_mode,is_active,deleted_at,category,is_manufactured,is_intermediate',{count:'exact'}).eq('name','BISCOITO PARA ALFAJOR').eq('is_active',true).is('deleted_at',null)),
    variants:id=>allRows(()=>db.from('product_variants').select('id,product_id,variant_name,sku,unit,is_active',{count:'exact'}).eq('product_id',id)),
    presentations:id=>allRows(()=>db.from('commercial_presentations').select('id,product_id,variant_id,name,commercial_unit_label,conversion_factor,composition_mode,is_active',{count:'exact'}).eq('product_id',id).eq('is_active',true)),
  });
}
/** Generic, operator-only catalogue discovery. Existing commercial writers,
 * price/availability rules and product restrictions remain sovereign. */
type CatalogComponent={id:string;presentation_id:string;product_id:string;variant_id:string;quantity:number|string};
type CatalogProduct=AvailabilityProduct&{price?:number|string|null};
type CatalogVariant=AvailabilityVariant&{price_override?:number|string|null};
type CommercialCatalogReader={catalog:()=>Promise<CatalogProduct[]>;variants:()=>Promise<CatalogVariant[]>;presentations:(id:string)=>Promise<BiscuitPresentation[]>;components?:(ids:string[])=>Promise<CatalogComponent[]>;priceRows?:()=>Promise<CrmCommercialPriceRow[]>};
/** Read-only composition explanation via the canonical sale expansion. The
 * zero price is solely an internal validation argument, never a price quote.
 * No expanded line is persisted or passed to a commercial writer. */
export function describeRegisteredComposite(
  product:AvailabilityProduct,presentation:BiscuitPresentation,components:CatalogComponent[],
  products:AvailabilityProduct[],variants:AvailabilityVariant[],
):string|null{
  try{
    if(presentation.composition_mode!=='composite'||presentation.variant_id!==null||!presentation.name.trim()||!presentation.commercial_unit_label.trim()||!presentation.is_active||presentation.product_id!==product.id)return null;
    const linked=components.filter(c=>c.presentation_id===presentation.id);
    if(!linked.length||new Set(linked.map(c=>c.id)).size!==linked.length)return null;
    const physicalProducts=products.filter(p=>p.is_active&&!p.deleted_at&&!p.is_intermediate&&p.variation_mode==='variacoes_fisicas');
    const physicalVariants=variants.filter(v=>v.is_active&&isSaleVariantAllowed(v.product_id,v.id));
    if(new Set(physicalProducts.map(p=>p.id)).size!==physicalProducts.length||new Set(physicalVariants.map(v=>v.id)).size!==physicalVariants.length)return null;
    const rows=expandCommercialOrderItem(product,null,1,0,{
      ...presentation,composition_mode:'composite',conversion_factor:Number(presentation.conversion_factor),
      components:linked.map(c=>({product_id:c.product_id,variant_id:c.variant_id,quantity:Number(c.quantity)})),
      notes:null,created_at:'',updated_at:''
    },null,{products:physicalProducts,variants:physicalVariants});
    const parts=rows.map(row=>{
      const p=physicalProducts.find(p=>p.id===row.product_id);
      const v=physicalVariants.find(v=>v.id===row.variant_id);
      if(!p||!v||!p.name.trim()||!v.variant_name.trim()||!(v.unit||p.unit)?.trim())throw Error('incomplete component identity');
      return row.quantity+' '+row.physical_unit_label+' '+(p.id===product.id?'':p.name+' / ')+v.variant_name;
    });
    return presentation.name+' ['+presentation.commercial_unit_label+']: '+parts.join(' + ');
  }catch{return null;}
}
export function parseCrmCatalogDiscovery(messages:readonly string[]):string|null{
  const lines=messages.flatMap(m=>m.split(/\r?\n/)).map(m=>normalizeSaleSearch(m).replace(/[.!?]+$/,'').trim()).filter(Boolean);
  const greeting=/^(?:(?:oi|ola)[ ,]+)?(?:bom dia|boa tarde|boa noite)$|^(?:oi|ola)$/;
  const introduction=/^(?:consegui|peguei|recebi) o contato de voces$/;
  const location=/^sou (?:aqui )?(?:de|do|da) [a-z]+(?: [a-z]+){0,4}$/;
  const query=/^(?:(?:gostaria de saber|queria saber|quero saber) se )?(?:(?:voces?|vc|vcs) )?(?:tem|teria|teriam|vendem|vende|trabalham com|trabalha com) (.+)$/;
  const safe=(s:string)=>! /\b(?:e|mas|nao|nem|ou|precos?|valor(?:es)?|frete|prazo|entrega|desconto|pagamento|pix|pedido|producao|quantidade|amanha|hoje|quanto|estoque|disponivel|disponiveis|disponibilidade)\b/.test(s);
  const queries=lines.map(l=>l.match(query)?.[1]).filter((q):q is string=>Boolean(q));
  if(queries.length!==1||!lines.every(l=>query.test(l)||greeting.test(l)||introduction.test(l)||(location.test(l)&&safe(l))))return null;
  const term=queries[0].replace(/^(?:o|a|os|as) /,'').trim();
  if(!safe(term)||!/^[a-z0-9][a-z0-9 .-]{2,79}$/.test(term)||!/[a-z]{3}/.test(term))return null;
  return term;
}
/** Internal default only: reuse the sale form's calculation, not a quote. */
export function describeCatalogDefaultPrice(product:CatalogProduct,variant:CatalogVariant|null,presentation:BiscuitPresentation|null):string|null{
  try{
    if(!product.is_active||product.deleted_at||product.is_intermediate||!isSaleVariantAllowed(product.id,variant?.id)||variant&&variant.is_active!==true)return null;
    validatePhysicalIdentity(product,variant?.id??null,variant,{requireActiveVariant:true});
    if(presentation&&(!presentation.is_active||presentation.product_id!==product.id||presentation.variant_id!==(variant?.id??null)||presentation.composition_mode!=='single'||!presentation.name.trim()||!presentation.commercial_unit_label.trim()))return null;
    const factor=Number(presentation?.conversion_factor??1);
    if(!Number.isFinite(factor)||factor<=0)return null;
    const unit=getPhysicalIdentityUnit(product,variant);
    if(!unit.trim()||!product.name.trim()||(variant&&!variant.variant_name.trim()))return null;
    const label=(variant?variant.variant_name+' · ':'')+(presentation?presentation.name+' ['+presentation.commercial_unit_label+']':'unidade física ['+unit+']');
    if((product.id===CHOCOLATE_BASE_PRODUCT_ID&&isChocolateCB3(presentation?.id))||(product.id===AMENDOIM_TORRADO_PRODUCT_ID&&isAmendoimAM3(presentation?.id)))return label+': preço negociado a informar; não usar valor por grama.';
    const laboratory=product.id===GLUCODRY_PRODUCT_ID&&isGlucodryGD2(presentation?.id);
    if(laboratory&&factor!==1)return null;
    const raw=variant?.price_override??product.price;
    if(!laboratory&&(raw===null||raw===undefined||String(raw).trim()===''||!Number.isFinite(Number(raw))||Number(raw)<=0))return null;
    const amount=getDefaultCommercialUnitPrice({...product,price:product.price==null?null:Number(product.price)},variant?{...variant,price_override:variant.price_override==null?null:Number(variant.price_override)}:null,presentation?{id:presentation.id,conversion_factor:factor}:null);
    if(!Number.isFinite(amount)||amount<=0)return null;
    const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL',minimumFractionDigits:2,maximumFractionDigits:10}).format(amount);
    return label+': '+money+(laboratory?' (referência de laboratório GD2; apenas um saco fechado por pedido; valor editável)':' (padrão cadastral por '+(presentation?presentation.commercial_unit_label:unit)+', não preço aprovado)');
  }catch{return null;}
}
/** Narrow simple price questions only; other live-data requests keep their existing route. */
export function parseCrmCatalogPriceDiscovery(messages:readonly string[]):string|null{
  let count=0;
  const converted=messages.map(message=>message.split(/\r?\n/).map(line=>{
    const text=normalizeSaleSearch(line).trim();
    const match=/^(?:quanto custa|qual (?:e )?o (?:preco|valor)(?: d[eoas])?|qual (?:preco|valor)(?: d[eoas])?|(?:preco|valor) d[eoas])\s+(.+)$/.exec(text);
    if(!match)return line;
    count++;
    const term=match[1].replace(/[.!?]+$/,'').trim();
    if(/^\d/.test(term)||/\b(?:mesmo|anterior|combinado|negociado|revenda|atacado|caixas?|kits?|pacotes?|bandejas?|displays?)\b/.test(term))return 'consulta fora do recorte';
    return 'tem '+term.replace(/^(?:bolachas?)\s+(?:pra|para|de)\s+alfajor(?:es)?\b/,'biscoito para alfajor');
  }).join('\n'));
  return count===1?parseCrmCatalogDiscovery(converted):null;
}
export async function prepareRegisteredCommercialCatalog(query:string,reader:CommercialCatalogReader):Promise<AvailabilityLookupResult|null>{
  try{
    const [products,variants]=await Promise.all([reader.catalog(),reader.variants()]);
    const eligible=products.filter(p=>p.is_active&&!p.deleted_at&&!p.is_intermediate);
    const active=variants.filter(v=>v.is_active&&isSaleVariantAllowed(v.product_id,v.id));
    // Match complete words as well as the existing sale-search helper. No fuzzy
    // selection, no name inferred from a different product, no SKU substitution.
    const tokens=(s:string)=>words(s).split(' ').filter(Boolean);
    const significant=tokens(query).filter(w=>!['de','do','da','para','pra','com'].includes(w));
    if(!significant.length)return null;
    const matches=eligible.filter(p=>{
      const pv=active.filter(v=>v.product_id===p.id);
      const base=p.name+' '+p.sku;
      const identities=[base,...pv.map(v=>base+' '+v.variant_name+' '+v.sku)];
      const normalizedQuery=significant.join(' ');
      return matchesSaleProduct(p,pv,normalizedQuery)&&identities.some(i=>significant.every(w=>tokens(i).includes(w)));
    });
    if(!matches.length)return null;
    if(matches.length>1)return reason('Consulta ao cadastro comercial · '+matches.length+' candidatos: '+matches.slice(0,12).map(p=>p.name+' ('+(p.category??'categoria não informada')+')').join('; ')+(matches.length>12?'; demais candidatos não exibidos':'')+'. Confirme a identidade antes de consultar condição comercial. Cadastro não comprova oferta ou estoque.');
    const product=matches[0];
    const pv=active.filter(v=>v.product_id===product.id);
    const presentations=(await reader.presentations(product.id)).filter(p=>p.product_id===product.id&&p.is_active);
    const names=pv.map(v=>v.variant_name+' ('+v.unit+')');
    const validated:string[]=[];
    const composites:string[]=[];
    const pricePresentations:PricePresentation[]=[];
    const defaultReferences:string[]=[];
    for(const v of product.variation_mode==='variacoes_fisicas'?pv:[null]){
      const reference=describeCatalogDefaultPrice(product,v,null);
      if(reference)defaultReferences.push(reference);
    }
    const compositeIds=presentations.filter(p=>p.composition_mode==='composite').map(p=>p.id);
    const components=compositeIds.length&&reader.components?await reader.components(compositeIds):[];
    let unresolved=0;
    for(const p of presentations){
      if(p.composition_mode==='composite'){
        const description=describeRegisteredComposite(product,p,components,eligible,active);
        if(description)composites.push(description);else unresolved++;
        continue;
      }
      const v=pv.find(v=>v.id===p.variant_id);
      if(p.composition_mode!=='single'||!p.name.trim()||!p.commercial_unit_label.trim()||!Number.isFinite(Number(p.conversion_factor))||Number(p.conversion_factor)<=0){unresolved++;continue;}
      try{validatePhysicalIdentity(product,p.variant_id,v,{requireActiveVariant:true});}
      catch{unresolved++;continue;}
      if(!isSaleVariantAllowed(product.id,p.variant_id)){unresolved++;continue;}
      validated.push(p.name+(v?' — '+v.variant_name:'')+' ['+p.commercial_unit_label+']');
      pricePresentations.push({...p,conversion_factor:Number(p.conversion_factor)});
      const defaultReference=describeCatalogDefaultPrice(product,v??null,p);
      if(defaultReference)defaultReferences.push(defaultReference);
    }
    let priceEvidence='';
    if(reader.priceRows){
      try{
        const source=await reader.priceRows();
        priceEvidence=' '+describeRegisteredDirectPrice(source,product,pricePresentations);
        const exact=source.filter(r=>r.is_active&&!r.deleted_at&&r.name===product.name);
        if(exact.length===1&&exact[0].id===product.id&&!exact[0].attributes?.crm_direct_whatsapp_price_table){
          priceEvidence+=' Referências internas do preenchimento padrão da venda ('+defaultReferences.length+'): '+(defaultReferences.slice(0,12).join('; ')||'nenhum valor positivo reconciliado')+(defaultReferences.length>12?' · mais '+(defaultReferences.length-12)+' não exibidas':'')+'. Não são cotação vigente; confira a oferta, unidade, quantidade, condições e estoque antes de responder.'+(composites.length?' Apresentações compostas: preço não inferido pela soma dos componentes.':'');
        }
      }
      catch{priceEvidence=' Preço WhatsApp direto: leitura da fonte indisponível; nenhum valor inferido.';}
    }
    const list=(items:string[])=>items.slice(0,12).join('; ')+(items.length>12?' · mais '+(items.length-12)+' não exibidos':'');
    return reason('Consulta ao cadastro comercial · '+product.name+' · categoria: '+(product.category??'não informada')+' · unidade física do cadastro: '+product.unit+'. Variantes ativas elegíveis ('+names.length+'): '+(list(names)||'nenhuma variante listada')+'. Apresentações simples vinculadas ('+validated.length+'): '+(list(validated)||'nenhuma confirmada')+'. Apresentações compostas reconciliadas ('+composites.length+'): '+(list(composites)||'nenhuma confirmada')+'.'+(unresolved?' Apresentações compostas, restritas ou não reconciliadas: '+unresolved+'; conferir no cadastro.':'')+priceEvidence+' Informação interna: confirme oferta ao cliente, preço, saldo e condições pelo fluxo oficial. Nenhuma resposta automática ou preço inferido.');
  }catch{return reason('Não foi possível completar a leitura do cadastro comercial. Confira a fonte oficial; nenhuma oferta, preço ou disponibilidade inferidos.');}
}
export async function lookupRegisteredCommercialCatalog(query:string):Promise<AvailabilityLookupResult|null>{
  return prepareRegisteredCommercialCatalog(query,{
    catalog:()=>allRows<CatalogProduct>(()=>db.from('products').select('id,name,sku,unit,variation_mode,is_active,deleted_at,category,is_manufactured,is_intermediate,price',{count:'exact'}).eq('is_active',true).is('deleted_at',null).eq('is_intermediate',false)),
    variants:()=>allRows<CatalogVariant>(()=>db.from('product_variants').select('id,product_id,variant_name,sku,unit,is_active,price_override',{count:'exact'}).eq('is_active',true)),
    presentations:id=>allRows(()=>db.from('commercial_presentations').select('id,product_id,variant_id,name,commercial_unit_label,conversion_factor,composition_mode,is_active',{count:'exact'}).eq('product_id',id).eq('is_active',true)),
    priceRows:readOfficialWhatsappPriceRows,
    components:async ids=>{
      const rows:CatalogComponent[]=[];
      for(let offset=0;offset<ids.length;offset+=100){
        const chunk=ids.slice(offset,offset+100);
        rows.push(...await allRows<CatalogComponent>(()=>db.from('commercial_presentation_components').select('id,presentation_id,product_id,variant_id,quantity',{count:'exact'}).in('presentation_id',chunk)));
      }
      return rows;
    },
  });
}
/** B01: explicit identity, not a fuzzy package conversion. A quantity, when
 * present, is a positive integer number of commercial presentations. */
type NaturalAlfajorIdentity={label:'bandeja'|'kit';factor:number;variant:'Chocolate Branco'|'Chocolate Meio Amargo'|null};
type PresentationStockRequest={name:string;quantity:number|null;includePrice?:boolean;budgetCents?:number;includeProduction?:boolean;prepareProposal?:boolean;naturalAlfajor?:NaturalAlfajorIdentity};
/** C01: narrow whole-message natural grammar; no inferred flavor, size or
 * additional terms. The official 18-piece tray is the only implicit factor.
 * Identity is resolved against the live registered product/variant below. */
export function parseNaturalAlfajorPresentationQuestion(question:string):PresentationStockRequest|null{
 const text=normalizeSaleSearch(question).replace(/[?!.]+$/,'').trim().replace(/\s+/g,' ');
 const m=/^(?:(?:oi|ola),?\s+)?(?:(?:voces?|vcs|vc)\s+)?(tem|teria|teriam|quanto fica|quanto custa|qual o valor de|qual o preco de)\s+([1-9]\d{0,5})\s+(bandejas?|kits?)\s+de\s+(?:(36|72|504)\s+)?alfajor(?:es)?(?:\s+60\s*g)?(?:\s+(?:de\s+)?(?:chocolate\s+)?(brancos?|meio amargos?))?$/.exec(text);
 if(!m)return null;
 const label=m[3].startsWith('bandeja')?'bandeja':'kit';
 if(label==='bandeja'&&m[4]||label==='kit'&&!m[4])return null;
 const factor=label==='bandeja'?18:Number(m[4]);
 const variant=m[5]?(m[5].startsWith('branco')?'Chocolate Branco':'Chocolate Meio Amargo'):null;
 return {name:'Alfajor 60g',quantity:Number(m[2]),includePrice:!['tem','teria','teriam'].includes(m[1]),naturalAlfajor:{label,factor,variant}};
}
/** B05.1 — explicit current-quantity proposal request; never infer terms. */
export function parseRegisteredPresentationProposalQuestion(question:string):PresentationStockRequest|null{
 const text=normalizeSaleSearch(question).trim().replace(/[?!.]+$/,'').trim();
 const m=/^(?:proposta|preparar proposta) de ([1-9]\d{0,5}) da apresentacao\s+(.+)$/.exec(text);
 if(!m||m[2].length>180||/[?!;\n\r]/.test(m[2])||/\b(?:frete|desconto|parcelamento|pagamento|pix|prazo|entrega|preco|valor|orcamento|amanha|hoje|ate|negociado|combinado|producao)\b/.test(m[2]))return null;
 return {name:m[2],quantity:Number(m[1]),prepareProposal:true};
}
/** B04: explicit planning consultation for a reconciled sale presentation.
 * No requested delivery date, no implicit calendar or factory capacity. */
export function parseRegisteredPresentationProductionQuestion(question:string):PresentationStockRequest|null{
 const text=normalizeSaleSearch(question).trim().replace(/[?!.]+$/,'').trim();
 const m=/^producao programada de ([1-9]\d{0,5}) da apresentacao\s+(.+)$/.exec(text);
 if(!m||m[2].length>180||/[?!;\n\r]/.test(m[2])||/\b(?:frete|desconto|parcelamento|pagamento|pix|prazo|entrega|preco|valor|orcamento|amanha|hoje|ate|negociado|combinado)\b/.test(m[2]))return null;
 return {name:m[2],quantity:Number(m[1]),includeProduction:true};
}
/** Explicit goods budget + exact presentation; no assumed product or mix. */
export function parseRegisteredPresentationBudgetQuestion(question:string):PresentationStockRequest|null{
 const text=normalizeSaleSearch(question).trim().replace(/[?!.]+$/,'').trim();
 const m=/^orcamento de r\$\s*(\d{1,7})(?:,(\d{1,2}))?\s+para a apresentacao\s+(.+)$/.exec(text);
 if(!m||m[3].length>180||/[?!\n\r]/.test(m[3])||/\b(?:frete|desconto|parcelamento|pagamento|pix|prazo|entrega|negociado|combinado|orcamento|restante)\b/.test(m[3]))return null;
 const budgetCents=Number(m[1])*100+Number((m[2]??'').padEnd(2,'0'));
 if(!Number.isSafeInteger(budgetCents)||budgetCents<=0)return null;
 return {name:m[3],quantity:null,budgetCents};
}
/** B02: complete explicit joint inquiry; do not split unrelated questions. */
export function parseRegisteredPresentationPriceQuestion(question:string):PresentationStockRequest|null{
 const text=normalizeSaleSearch(question).trim().replace(/[?!.]+$/,'').trim();
 const m=/^(?:estoque e preco|disponibilidade e preco) de ([1-9]\d{0,5}) da apresentacao\s+(.+)$/.exec(text);
 if(!m||m[2].length>180||/[?\n\r!]/.test(m[2])||/\b(?:frete|desconto|parcelamento|pagamento|pix|prazo|entrega|negociado|combinado|orcamento)\b/.test(m[2]))return null;
 return {name:m[2],quantity:Number(m[1]),includePrice:true};
}
/** Use the same exact commercial-unit contract as the existing sale form.
 * No implicit factor conversion to a different pricing tier. */
function presentationPriceBasis(rows:CrmCommercialPriceRow[],product:AvailabilityProduct,selected:BiscuitPresentation,componentProductIds:string[]){
 if(!isFinishedAvailabilityProduct(product)||selected.product_id!==product.id||!selected.is_active||!componentProductIds.length||componentProductIds.some(id=>id!==product.id))return null;
 const exact=rows.filter(r=>r.is_active&&!r.deleted_at&&r.name===product.name);
 if(exact.length!==1||exact[0].id!==product.id)return null;
 const table=exact[0].attributes?.crm_direct_whatsapp_price_table;
 const factor=Number(selected.conversion_factor);
 if(!table||!Number.isSafeInteger(factor)||factor<=0||!['unit','bandeja'].includes(table.unit))return null;
 const multiplier=directPricingMultiplier(product.name,{commercial_unit_label:selected.commercial_unit_label,conversion_factor:factor},table.unit);
 return multiplier===null?null:{table,multiplier};
}
function resolvePresentationPriceReference(rows:CrmCommercialPriceRow[],product:AvailabilityProduct,selected:BiscuitPresentation,quantity:number,componentProductIds:string[],today=directCommercialDate()){
 const basis=presentationPriceBasis(rows,product,selected,componentProductIds);
 if(!basis||!Number.isSafeInteger(quantity)||quantity<=0||!Number.isSafeInteger(quantity*basis.multiplier))return null;
 const {table,multiplier}=basis,unit=table.unit;
 const ref=resolveDirectPriceReference(rows,product.name,quantity*multiplier,today);
 if(!ref||ref.unit!==unit)return null;
 const cents=directPresentationPriceCents(ref.unitPrice,multiplier);
 if(cents===null||!Number.isSafeInteger(cents*quantity))return null;
 return {ref,unit,cents,totalCents:cents*quantity,multiplier};
}
export function describePresentationPriceReference(rows:CrmCommercialPriceRow[],product:AvailabilityProduct,selected:BiscuitPresentation,quantity:number,componentProductIds:string[],today=directCommercialDate()):string{
 const priced=resolvePresentationPriceReference(rows,product,selected,quantity,componentProductIds,today);
 if(!priced)return 'Preço oficial da apresentação não confirmado; não calcular total nem substituir por preço cadastral, histórico ou negociado.';
 const {ref,unit,cents,multiplier}=priced;
 const money=(n:number)=>'R$ '+(n/100).toFixed(2).replace('.',',');
 return 'Tabela WhatsApp direto · faixa '+ref.tier+' · '+(multiplier===1?quantity+' '+(unit==='bandeja'?'bandeja(s)':'unidade(s)')+' a '+money(cents):quantity+' apresentação(ões) a '+money(cents)+' · '+ref.quantity+' '+(unit==='bandeja'?'bandejas equivalentes':'unidades físicas')+' a '+money(Math.round(ref.unitPrice*100))+' por unidade-base')+' · total de referência dos produtos '+money(cents*quantity)+' · vigência desde '+ref.validFrom+(ref.validUntil?' até '+ref.validUntil:'')+'. Não é cotação aprovada para este cliente; preservar condições negociadas. Frete e demais condições não incluídos.';
}
/** Same candidate algorithm as the existing budget engine, with a reconciled physical cap. */
export function describePresentationBudgetReference(rows:CrmCommercialPriceRow[],product:AvailabilityProduct,selected:BiscuitPresentation,budgetCents:number,capacity:number,componentProductIds:string[],today=directCommercialDate()):string{
 const absent='Não foi possível reconciliar a tabela oficial com esta apresentação e orçamento; nenhuma alternativa calculada.';
 const basis=presentationPriceBasis(rows,product,selected,componentProductIds);
 if(!basis||!Number.isSafeInteger(budgetCents)||budgetCents<=0)return absent;
 const candidates=boundedBudgetCandidates(basis.table,budgetCents,capacity,today,qty=>resolveDirectPriceReference(rows,product.name,qty,today)?.unitPrice??null,basis.multiplier);
 if(!candidates)return absent;
 const money=(cents:number)=>'R$ '+(cents/100).toFixed(2).replace('.',',');
 const caveat=' Subtotais de produtos; frete, desconto e demais condições não incluídos. Referência interna sem reserva ou cotação aprovada; preservar condições negociadas.';
 if(!candidates.length)return 'Nenhuma apresentação completa cabe simultaneamente no orçamento de '+money(budgetCents)+' e na capacidade registrada de '+capacity+'.'+caveat;
 const alternatives=candidates.slice(0,2).map(c=>c.qty+' apresentações completas a '+money(c.unitCents)+' · subtotal '+money(c.totalCents)+' · saldo do orçamento '+money(budgetCents-c.totalCents));
 return 'Orçamento de produtos: '+money(budgetCents)+' · alternativas limitadas pelo estoque e pela tabela vigente, em ordem de maior quantidade: '+alternatives.join(' | ')+'.'+caveat;
}
/** Resolve existing presentation names, optionally qualified by the exact
 * registered variant or product. Do not infer a package or choose a variant.
 * The same resolver serves stock, pricing, budgets, production and drafts.
 */
const presentationIdentityKey=(value:string)=>normalizeSaleSearch(value).replace(/\s+[—–-]\s+/g,' — ').replace(/\s+/g,' ').trim();
function memoPresentationReader(reader:AvailabilityReader):AvailabilityReader{
 const cache=new Map<string,Promise<AvailabilityVariant[]>>();
 return {...reader,variants:id=>{
  let entry=cache.get(id);if(!entry){entry=reader.variants(id);cache.set(id,entry);}return entry;
 }};
}
async function presentationIdentityLabels(p:BiscuitPresentation,products:AvailabilityProduct[],reader:AvailabilityReader):Promise<string[]>{
 const product=products.find(x=>x.id===p.product_id);
 if(!product)return [];
 if(p.variant_id===null)return [p.name+' — '+product.name];
 const variants=(await reader.variants(p.product_id)).filter(v=>v.id===p.variant_id&&v.product_id===p.product_id&&v.is_active===true);
 if(variants.length!==1||!isSaleVariantAllowed(p.product_id,p.variant_id))return [];
 return [p.name+' — '+variants[0].variant_name,p.name+' — '+product.name+' — '+variants[0].variant_name];
}
async function resolvePresentationIdentity(name:string,registered:BiscuitPresentation[],products:AvailabilityProduct[],reader:AvailabilityReader){
 const requested=presentationIdentityKey(name);
 const exact=registered.filter(p=>presentationIdentityKey(p.name)===requested);
 const prefixes=registered.filter(p=>requested.startsWith(presentationIdentityKey(p.name)+' — '));
 const qualified=(await Promise.all(prefixes.map(async p=>({p,labels:await presentationIdentityLabels(p,products,reader)})))).filter(entry=>entry.labels.some(label=>presentationIdentityKey(label)===requested)).map(entry=>entry.p);
 const matches=[...new Map([...exact,...qualified].map(p=>[p.id,p])).values()];
 // Duplicated rows or an ambiguous qualified label never select a record.
 if(new Set(registered.map(p=>p.id)).size!==registered.length)throw Error('duplicate presentation records');
 let options:string[]=[];
 if(matches.length>1){
  const labels=(await Promise.all(matches.map(p=>presentationIdentityLabels(p,products,reader)))).flat();
  options=labels.filter(label=>labels.filter(other=>presentationIdentityKey(other)===presentationIdentityKey(label)).length===1).slice(0,8);
 }
 return {matches,options};
}
type PresentationMixRequest={names:[string,string];budgetCents:number;includeProduction?:boolean;prepareProposal?:boolean};
/** Two explicit presentation identities, no inferred mix or additional terms. */
export function parseRegisteredPresentationMixQuestion(question:string):PresentationMixRequest|null{
 const text=normalizeSaleSearch(question).trim().replace(/[?!.]+$/,'').trim();
 const includeProduction=text.startsWith('orcamento com producao programada de ');
 const prepareProposal=text.startsWith('proposta com orcamento de ');
 const query=includeProduction?text.replace('orcamento com producao programada de ','orcamento de '):prepareProposal?text.replace('proposta com orcamento de ','orcamento de '):text;
 const m=/^orcamento de r\$\s*(\d{1,7})(?:,(\d{1,2}))?\s+para as apresentacoes\s+([^;]+);\s*([^;]+)$/.exec(query);
 if(!m)return null;
 const names=[m[3].trim(),m[4].trim()] as [string,string];
 if(names[0]===names[1]||names.some(n=>!n||n.length>180||/[?!\n\r]/.test(n)||/\b(?:frete|desconto|parcelamento|pagamento|pix|prazo|entrega|negociado|combinado|orcamento|restante)\b/.test(n)))return null;
 const budgetCents=Number(m[1])*100+Number((m[2]??'').padEnd(2,'0'));
 if(prepareProposal&&names.some(n=>/\b(?:producao|programada|amanha|hoje|ate|preco|valor)\b/.test(n)))return null;
 return Number.isSafeInteger(budgetCents)&&budgetCents>0?{names,budgetCents,...(includeProduction?{includeProduction:true}:{}),...(prepareProposal?{prepareProposal:true}:{})}:null;
}
/** Two-presentation exact search. Aggregate physical consumption before
 * comparing stock; same product tiers apply to the combined commercial qty.
 * Criterion: greatest count of presentations; ties favor balance, then
 * investment usage. No claim of profitability or equivalent physical units. */
export async function prepareRegisteredPresentationMix(request:PresentationMixRequest,reader:AvailabilityReader):Promise<AvailabilityLookupResult>{
 const fail=()=>reason('Não foi possível reconciliar o mix, componentes e tabela oficial; nenhuma composição calculada.');
 try{
  if(!reader.presentations||!reader.priceRows||request.names.length!==2||!Number.isSafeInteger(request.budgetCents)||request.budgetCents<=0||request.prepareProposal&&request.includeProduction)return fail();
  const products=(await reader.catalog()).filter(isFinishedAvailabilityProduct);
  const registered=(await reader.presentations()).filter(p=>p.is_active&&products.some(x=>x.id===p.product_id));
  const memoReader=memoPresentationReader(reader);
  const identities=await Promise.all(request.names.map(name=>resolvePresentationIdentity(name,registered,products,memoReader)));
  if(identities.some(i=>i.matches.length!==1)){
   const options=identities.flatMap(i=>i.options);
   return reason('Apresentação não localizada de forma única no cadastro; confira os dois nomes exatos. Nenhuma composição calculada.'+(options.length?' Opções cadastradas: '+options.join('; ')+'.':''));
  }
  const [a,b]=identities.map(i=>i.matches[0]);
  if(a.id===b.id)return fail();
  const [ea,eb]=await Promise.all([expandRegisteredPresentation(a,products,memoReader),expandRegisteredPresentation(b,products,memoReader)]);
  const all=[...ea.expanded,...eb.expanded];
  const snapshots=new Map(await Promise.all([...new Set(all.map(r=>r.product_id))].map(async id=>[id,await reader.snapshot(id)] as const)));
  const identity=(r:{product_id:string;variant_id:string|null})=>JSON.stringify([r.product_id,r.variant_id]);
  const needsA=new Map(ea.expanded.map(r=>[identity(r),r.quantity]));
  const needsB=new Map(eb.expanded.map(r=>[identity(r),r.quantity]));
  const balances=new Map<string,{label:string;saldo:number}>();
  const signedBalances=new Map<string,{productId:string;variantId:string|null;balance:number}>();
  for(const row of all){
   const k=identity(row);if(balances.has(k))continue;
   const p=products.find(x=>x.id===row.product_id);
   const v=row.variant_id===null?null:[...ea.variants,...eb.variants].find(x=>x.id===row.variant_id)??null;
   const snapshot=snapshots.get(row.product_id);
   if(!p||!snapshot||!isSaleVariantAllowed(p.id,row.variant_id)||row.variant_id!==null&&!v)return fail();
   const value=projectRegisteredAvailability(p,v,snapshot);
   if(value.kind==='unknown'||value.openIncidents||!Number.isSafeInteger(value.planningBalance))return reason('Capacidade conjunta não confirmada: confira saldos e ocorrências de todos os componentes em Operações. Nenhuma composição calculada.');
   balances.set(k,{label:p.name+(v?' — '+v.variant_name:''),saldo:Math.max(0,value.planningBalance)});
   signedBalances.set(k,{productId:p.id,variantId:row.variant_id,balance:value.planningBalance});
  }
  const rows=await reader.priceRows(),today=directCommercialDate();
  const basisA=presentationPriceBasis(rows,ea.product,a,ea.expanded.map(r=>r.product_id));
  const basisB=presentationPriceBasis(rows,eb.product,b,eb.expanded.map(r=>r.product_id));
  if(!basisA||!basisB)return fail();
  const {table:ta,multiplier:ma}=basisA,{table:tb,multiplier:mb}=basisB;
  const pa=(qty:number)=>resolveDirectPriceReference(rows,ea.product.name,qty,today)?.unitPrice??null;
  const pb=(qty:number)=>resolveDirectPriceReference(rows,eb.product.name,qty,today)?.unitPrice??null;
  const same=ea.product.id===eb.product.id;
  if(same&&ta.unit!==tb.unit)return fail();
  // Validate both entire tables even when no physical combination fits.
  if(!boundedBudgetCandidates(ta,0,0,today,pa)||!boundedBudgetCandidates(tb,0,0,today,pb))return fail();
  const solve=(balances:Map<string,{label:string;saldo:number}>,prepareProposal=false):AvailabilityLookupResult=>{
  const capacity=(needs:Map<string,number>,other:Map<string,number>,qty:number)=>Math.min(...[...needs].map(([k,n])=>Math.floor((balances.get(k)!.saldo-(other.get(k)??0)*qty)/n)));
  const capA=capacity(needsA,needsB,1);
  const capB=capacity(needsB,needsA,1);
  const none=()=>reason('Nenhuma composição com pelo menos uma de cada apresentação cabe simultaneamente no orçamento e no estoque compartilhado. Confira preferências; nenhuma substituição automática.');
  if(capA<1||capB<1)return none();
  const upper=boundedBudgetCandidates(ta,request.budgetCents,capA,today,pa,ma);
  // For same-product tiers a lower combined price may enable a larger A
  // quantity than pricing A alone. Use the minimum tier price as an upper bound.
  const minCents=Math.min(...ta.prices.map(t=>Math.round(t.price_brl*100)));
  const maxA=Math.min(capA,Math.floor(request.budgetCents/(minCents*ma)));
  if(!upper||!Number.isSafeInteger(maxA))return fail();
  if(maxA>10000)return reason('Mix fora do limite de busca exata desta versão (10.000 unidades da primeira apresentação); confira no formulário de vendas. Nenhuma composição presumida.');
  type Choice={qa:number;qb:number;ca:number;cb:number;total:number};
  let best:Choice|null=null;
  for(let qa=1;qa<=maxA;qa++){
   const maxB=capacity(needsB,needsA,qa);
   if(maxB<1)continue;
   let ca:number,cb:number,qb:number;
   if(same){
    const candidates=boundedBudgetCandidates(ta,request.budgetCents,maxB,today,pa,mb,qa*ma);
    if(!candidates)return fail();
    const choice=candidates[0];
    if(!choice)continue;
    qb=choice.qty;cb=choice.unitCents;ca=cb/mb*ma;
   }else{
    const price=pa(qa*ma);if(price===null)return fail();
    const cents=directPresentationPriceCents(price,ma);if(cents===null)return fail();
    ca=cents;
    const remaining=request.budgetCents-qa*ca;
    if(remaining<0)continue;
    const candidates=boundedBudgetCandidates(tb,remaining,maxB,today,pb,mb);
    if(!candidates)return fail();
    if(!candidates.length)continue;
    qb=candidates[0].qty;cb=candidates[0].unitCents;
   }
   const total=qa*ca+qb*cb;
   if(!Number.isSafeInteger(total)||total>request.budgetCents||[...balances].some(([k,v])=>(needsA.get(k)??0)*qa+(needsB.get(k)??0)*qb>v.saldo))return fail();
   const score=qa+qb,balance=Math.min(qa,qb);
   if(!best||score>best.qa+best.qb||score===best.qa+best.qb&&(balance>Math.min(best.qa,best.qb)||balance===Math.min(best.qa,best.qb)&&total>best.total))best={qa,qb,ca,cb,total};
  }
  if(!best)return none();
  const result=best;
  const money=(cents:number)=>'R$ '+(cents/100).toFixed(2).replace('.',',');
  const consumption=[...balances].map(([k,v])=>v.label+': consumo '+((needsA.get(k)??0)*result.qa+(needsB.get(k)??0)*result.qb)+' de '+v.saldo+' un. após demanda').join('; ');
  if(prepareProposal){
   // The draft consumes the optimizer's typed result directly, not its prose.
   const combined=result.qa*ma+result.qb*mb;
   const ra=resolveDirectPriceReference(rows,ea.product.name,same?combined:result.qa*ma,today);
   const rb=resolveDirectPriceReference(rows,eb.product.name,same?combined:result.qb*mb,today);
   if(!ra||!rb||directPresentationPriceCents(ra.unitPrice,ma)!==result.ca||directPresentationPriceCents(rb.unitPrice,mb)!==result.cb)return fail();
   const line=(product:AvailabilityProduct,p:BiscuitPresentation,qty:number,cents:number,needs:Map<string,number>)=>[
    'Produto: '+product.name,
    'Apresentação: '+p.name+' ['+p.commercial_unit_label+']',
    'Quantidade comercial: '+qty,
    'Composição física: '+[...needs].map(([k,n])=>balances.get(k)!.label+': '+n*qty+' un.').join('; '),
    'Preço por apresentação: '+money(cents),
    'Subtotal da linha: '+money(qty*cents),
   ].join('\n');
   const draft=[
    'RASCUNHO DE PROPOSTA COMPOSTA — REVISÃO DO OPERADOR',
    'Orçamento de produtos: '+money(request.budgetCents),
    '',
    'ITEM 1',
    line(ea.product,a,result.qa,result.ca,needsA),
    '',
    'ITEM 2',
    line(eb.product,b,result.qb,result.cb,needsB),
    '',
    'Subtotal dos produtos: '+money(result.total),
    'Saldo do orçamento: '+money(request.budgetCents-result.total),
    'Frete, desconto e pagamento: a definir; total final não calculado.',
    'Prazo e entrega: a confirmar.',
   ].join('\n');
   const pricing='Quantidade equivalente para faixa item 1: '+ra.quantity+'; item 2: '+rb.quantity+'. Faixa item 1: '+ra.tier+' · vigência desde '+ra.validFrom+(ra.validUntil?' até '+ra.validUntil:'')+'; faixa item 2: '+rb.tier+' · vigência desde '+rb.validFrom+(rb.validUntil?' até '+rb.validUntil:'')+'.';
   const stockRead=[...snapshots.values()].map(v=>v.readAt).join(', ');
   return reason(draft+'\n\nCONFERÊNCIA INTERNA\nConsumo agregado: '+consumption+'. Leitura de estoque: '+stockRead+'. '+pricing+' '+(same?'Faixa aplicada à quantidade comercial conjunta do mesmo produto. ':'Faixas calculadas separadamente por produto. ')+'Critério: maior número de apresentações, desempate por equilíbrio de quantidade e aproveitamento do investimento; não equivale a maior lucro. Somente saldo atual após demanda; produção futura não utilizada. Revise estoque, embalagem, preferências e condições antes de apresentar. Nenhuma reserva, aprovação, envio ou registro de venda; utilize o fluxo oficial após aceite.');
  }
  return reason('Mix consultivo: '+a.name+' — '+result.qa+' a '+money(result.ca)+'; '+b.name+' — '+result.qb+' a '+money(result.cb)+'. Total dos produtos '+money(result.total)+'; saldo do orçamento '+money(request.budgetCents-result.total)+'. '+(same?'Faixa aplicada à quantidade comercial conjunta do mesmo produto. ':'Faixas calculadas separadamente por produto. ')+'Consumo agregado: '+consumption+'. Critério: maior número de apresentações, desempate por equilíbrio de quantidade e aproveitamento do investimento; não equivale a maior lucro. Sem reserva, frete, desconto, garantia de entrega ou cotação aprovada.');
  };
  const current=solve(balances,request.prepareProposal===true);
  if(!request.includeProduction)return current;
  const caveat=' Cenário futuro hipotético com preços vigentes na leitura de hoje; não é estoque, reserva, cotação aprovada, capacidade de fábrica ou prazo confirmado. Confirme execução, insumos, embalagem e condições com Operações.';
  const prefix='Cenário atual (apenas saldo após demanda): '+current.reason;
  if(!reader.production)return reason(prefix+' | Programação oficial indisponível; cenário futuro não calculado.'+caveat);
  const futureBalances=new Map<string,{label:string;saldo:number}>();
  const observations=await Promise.all([...signedBalances].map(async([k,c])=>{
   const item=balances.get(k)!;
   let plan:ProductionPlanObservation;
   try{plan=observeProductionPlan(c.productId,c.variantId,await reader.production!(c.productId,c.variantId),today);}
   catch{plan={kind:'unknown',reason:'Não foi possível consultar a programação oficial.'};}
   return {k,c,item,plan};
  }));
  const productionEvidence:string[]=[];
  let unknown=false;
  for(const {k,c,item,plan} of observations){
   if(plan.kind==='unknown'){unknown=true;productionEvidence.push(item.label+': '+plan.reason);continue;}
   const projected=c.balance+plan.scheduled;
   if(!Number.isSafeInteger(projected)){unknown=true;productionEvidence.push(item.label+': saldo projetado inválido');continue;}
   futureBalances.set(k,{label:item.label,saldo:Math.max(0,projected)});
   productionEvidence.push(item.label+' · saldo atual após demanda '+c.balance+' un. · produção restante com data vigente '+plan.scheduled+' un. · vencida '+plan.overdue+' un. · sem data '+plan.undated+' un. · saldo projetado '+projected+' un. · datas '+(plan.scheduledDates.join(', ')||'nenhuma')+' · leitura '+plan.readAt);
  }
  const evidence=' | Programação por identidade física: '+productionEvidence.join('; ')+'. Ordens vencidas ou sem data excluídas da projeção.';
  if(unknown||futureBalances.size!==balances.size)return reason(prefix+evidence+' Cenário futuro não calculado: programação não reconciliada integralmente.'+caveat);
  const future=solve(futureBalances);
  return reason(prefix+evidence+' | Cenário futuro (produção programada, sem garantia): '+future.reason+caveat);

 }catch{return fail();}
}

export function parseRegisteredPresentationStockQuestion(question:string):PresentationStockRequest|null{
 const normalized=normalizeSaleSearch(question).trim().replace(/[?!.]+$/,'').trim();
 const match=/^(?:estoque (?:da|de) apresentacao|disponibilidade (?:da|de) apresentacao)\s+(.+)$/.exec(normalized);
 const quantityMatch=/^disponibilidade de ([1-9]\d{0,5}) da apresentacao\s+(.+)$/.exec(normalized);
 const name=quantityMatch?.[2]??match?.[1];
 if(!name||name.length>180||/[?\n\r]/.test(name))return null;
 return {name,quantity:quantityMatch?Number(quantityMatch[1]):null};
}
/** Shared physical expansion for single and multi-presentation consultations. */
async function expandRegisteredPresentation(selected:BiscuitPresentation,products:AvailabilityProduct[],reader:AvailabilityReader){
  const product=products.find(p=>p.id===selected.product_id)!;
  if(new Set(products.map(p=>p.id)).size!==products.length||!selected.name.trim()||!selected.commercial_unit_label.trim())throw Error('invalid identity');
  const factor=Number(selected.conversion_factor);
  if(!Number.isSafeInteger(factor)||factor<=0)throw Error('invalid factor');
  const linked=selected.composition_mode==='composite'&&reader.components?await reader.components(selected.id):[];
  if(selected.composition_mode!=='single'&&selected.composition_mode!=='composite')throw Error('invalid composition mode');
  if(selected.composition_mode==='composite'&&(selected.variant_id!==null||!linked.length||linked.some(c=>c.presentation_id!==selected.id)||new Set(linked.map(c=>c.id)).size!==linked.length))throw Error('invalid components');
  const ids=[...new Set([product.id,...linked.map(c=>c.product_id)])];
  if(ids.some(id=>!products.some(p=>p.id===id)))throw Error('component outside finished goods');
  const variants=(await Promise.all(ids.map(id=>reader.variants(id)))).flat();
  if(new Set(variants.map(v=>v.id)).size!==variants.length)throw Error('duplicate variants');
  const variant=selected.variant_id===null?null:variants.find(v=>v.id===selected.variant_id)??null;
  if(selected.composition_mode==='single'){
   if(!isSaleVariantAllowed(product.id,selected.variant_id))throw Error('restricted variant');
   validatePhysicalIdentity(product,selected.variant_id,variant,{requireActiveVariant:true});
  }
  const expanded=expandCommercialOrderItem(product,variant,1,0,{
    ...selected,conversion_factor:factor,composition_mode:selected.composition_mode,
    components:linked.map(c=>({product_id:c.product_id,variant_id:c.variant_id,quantity:Number(c.quantity)})),
    notes:null,created_at:'',updated_at:''
  },null,{products,variants});
  if(!expanded.length||new Set(expanded.map(r=>r.product_id+':'+r.variant_id)).size!==expanded.length
   ||expanded.some(r=>!Number.isSafeInteger(r.quantity)||r.quantity<=0)||expanded.reduce((n,r)=>n+r.quantity,0)!==factor)throw Error('invalid expansion');
  return {product,variants,expanded};
}
/** The scheduled remainder is separate from stock. Overdue and undated OPs
 * are evidence only. Negative planning balance is retained before adding
 * scheduled production so that existing demand is not counted as free supply. */
async function describePresentationProductionPlan(
 components:Array<{productId:string;variantId:string|null;label:string;pieces:number;balance:number}>,
 currentCapacity:number,requested:number,reader:AvailabilityReader,
):Promise<string>{
 const caveat=' Programação não é estoque, reserva, capacidade produtiva comprovada ou prazo de entrega; confirme execução, insumos e embalagem com Operações.';
 if(!reader.production)return 'Programação oficial indisponível; capacidade futura não confirmada.'+caveat;
 const today=directCommercialDate();
 const observations=await Promise.all(components.map(async c=>{
  let plan:ProductionPlanObservation;
  try{plan=observeProductionPlan(c.productId,c.variantId,await reader.production!(c.productId,c.variantId),today);}
  catch{plan={kind:'unknown',reason:'Não foi possível consultar a programação oficial.'};}
  return {c,plan};
 }));
 const details:string[]=[],limits:number[]=[];
 let unknown=false;
 for(const {c,plan} of observations){
  if(plan.kind==='unknown'){unknown=true;details.push(c.label+': '+plan.reason);continue;}
  const projected=c.balance+plan.scheduled;
  if(!Number.isSafeInteger(projected)){unknown=true;details.push(c.label+': saldo projetado fora do contrato físico');continue;}
  limits.push(Math.floor(Math.max(0,projected)/c.pieces));
  details.push(c.label+' · produção restante com data vigente '+plan.scheduled+' un. · vencida '+plan.overdue+' un. · sem data '+plan.undated+' un. · datas de programação '+(plan.scheduledDates.join(', ')||'nenhuma')+' · saldo projetado após demanda '+projected+' un. · leitura '+plan.readAt);
 }
 const evidence='Programação consultiva por componente: '+details.join('; ')+'.';
 if(unknown||limits.length!==components.length||!limits.length)return evidence+' Capacidade futura não confirmada; nenhuma projeção conjunta presumida.'+caveat;
 const projected=Math.min(...limits);
 const shortage=Math.max(0,requested-projected);
 return evidence+' Capacidade atual: '+currentCapacity+' apresentações completas. Capacidade teórica com produção de data vigente: '+projected+' apresentações completas (acréscimo projetado '+Math.max(0,projected-currentCapacity)+'). '+(shortage?'Ainda faltariam '+shortage+' apresentações completas no cenário programado.':'O cenário programado comportaria a solicitação informada.')+' Ordens vencidas ou sem data não entram no cálculo futuro.'+caveat;
}
/** Read-only projection, scoped to finished sweets. Expand one exact sale
 * presentation using the canonical order contract, then project every
 * physical identity independently using the existing MRP stock reader. */
export async function prepareRegisteredPresentationAvailability(
 request:PresentationStockRequest,reader:AvailabilityReader,
):Promise<AvailabilityLookupResult>{
 try{
  if(!reader.presentations||(request.includePrice||request.includeProduction||request.prepareProposal)&&request.quantity===null||request.quantity!==null&&(!Number.isSafeInteger(request.quantity)||request.quantity<=0))return reason('Apresentação ou quantidade comercial não reconciliada.');
  const products=(await reader.catalog()).filter(isFinishedAvailabilityProduct);
  const registered=(await reader.presentations()).filter(p=>p.is_active&&products.some(x=>x.id===p.product_id));
  const memoReader=memoPresentationReader(reader);
  let resolved:Awaited<ReturnType<typeof resolvePresentationIdentity>>;
  if(request.naturalAlfajor){
   const n=request.naturalAlfajor;
   const masters=products.filter(p=>p.name==='ALFAJOR ARTESANAL 60G DOCE DE LEITE');
   if(masters.length!==1)return reason('Produto mestre de alfajor não reconciliado; confira o cadastro.');
   const master=masters[0];
   const vs=(await memoReader.variants(master.id)).filter(v=>v.product_id===master.id&&v.is_active===true&&isSaleVariantAllowed(master.id,v.id));
   if(new Set(vs.map(v=>v.id)).size!==vs.length)return reason('Variantes não reconciliadas; nenhuma disponibilidade presumida.');
   const choices=registered.filter(p=>p.product_id===master.id&&p.commercial_unit_label===n.label&&Number(p.conversion_factor)===n.factor);
   if(!n.variant){
    const labels=(await Promise.all(choices.map(p=>presentationIdentityLabels(p,products,memoReader)))).flat();
    return reason('Qual cobertura ou composição o cliente prefere? Confira as apresentações cadastradas: '+(labels.join('; ')||'nenhuma opção reconciliada')+'. Nenhum saldo ou preço foi presumido.');
   }
   const matchingVariants=vs.filter(v=>normalizeSaleSearch(v.variant_name)===normalizeSaleSearch(n.variant!));
   if(matchingVariants.length!==1)return reason('Cobertura solicitada não identificada de forma única; confira o cadastro.');
   const matches=choices.filter(p=>p.composition_mode==='single'&&p.variant_id===matchingVariants[0].id);
   resolved={matches,options:[]};
  }else resolved=await resolvePresentationIdentity(request.name,registered,products,memoReader);
  const {matches,options}=resolved;
  if(matches.length!==1)return reason(matches.length?'Nome da apresentação ambíguo no cadastro. Confira a identidade comercial e a variante; nenhum saldo foi calculado.'+(options.length?' Opções cadastradas: '+options.join('; ')+'.':''):'Apresentação comercial ativa não localizada pelo nome exato; nenhuma conversão presumida.');
  const selected=matches[0];
  const {product,variants,expanded}=await expandRegisteredPresentation(selected,products,memoReader);
  const snapshots=new Map(await Promise.all([...new Set(expanded.map(r=>r.product_id))].map(async id=>[id,await reader.snapshot(id)] as const)));
  const detail:string[]=[],limits:number[]=[];
  const observed:Array<{productId:string;variantId:string|null;label:string;pieces:number;balance:number}>=[];
  let unresolved=false;
  for(const row of expanded){
   const p=products.find(x=>x.id===row.product_id);
   const v=row.variant_id===null?null:variants.find(x=>x.id===row.variant_id)??null;
   const snapshot=snapshots.get(row.product_id);
   if(!p||!snapshot||!isSaleVariantAllowed(p.id,row.variant_id)||row.variant_id!==null&&!v)throw Error('invalid expanded identity');
   const label=p.name+(v?' — '+v.variant_name:'');
   const value=projectRegisteredAvailability(p,v,snapshot);
   if(value.kind==='unknown'){unresolved=true;detail.push(label+': '+value.reason);continue;}
   const capacity=Math.floor(Math.max(0,value.planningBalance)/row.quantity);
   if(value.openIncidents)unresolved=true;
   limits.push(capacity);
   observed.push({productId:p.id,variantId:row.variant_id,label,pieces:row.quantity,balance:value.planningBalance});
   detail.push(label+' · '+row.quantity+' un. por apresentação · saldo físico '+value.physical+' · demanda pendente '+value.committed+' · saldo após demanda '+value.planningBalance+' · capacidade isolada '+capacity+' · leitura '+value.readAt+' · última atualização '+(value.latestBalanceAt??'não informada')+(value.openIncidents?' · ocorrência aberta de falta':''));
  }
  const evidence=selected.name+' ['+selected.commercial_unit_label+'] · '+detail.join('; ')+'.';
  if(unresolved||limits.length!==expanded.length)return reason(evidence+' Capacidade completa não confirmada; conferir componentes ou ocorrências em Operações.');
  const capacity=Math.min(...limits);
  const quantity=request.quantity===null?'':' Solicitação: '+request.quantity+' apresentações; '+(capacity>=request.quantity?'saldo registrado comporta a quantidade informada.':'saldo registrado insuficiente; faltam '+(request.quantity-capacity)+' apresentações completas.');
  let priceEvidence='';
  if(request.prepareProposal&&request.quantity!==null){
   const qty=request.quantity;
   if(capacity<qty)return reason(evidence+' Capacidade teórica: '+capacity+' apresentações completas. Solicitação: '+qty+'. Saldo registrado insuficiente; nenhum rascunho de proposta preparado.');
   if(!reader.priceRows)return reason(evidence+' Fonte oficial de preço indisponível; nenhum rascunho de proposta preparado.');
   let priced:ReturnType<typeof resolvePresentationPriceReference>;
   try{priced=resolvePresentationPriceReference(await reader.priceRows(),product,selected,qty,expanded.map(r=>r.product_id));}
   catch{priced=null;}
   if(!priced)return reason(evidence+' Tabela vigente ou unidade comercial não reconciliada; nenhum rascunho de proposta preparado.');
   if(observed.some(c=>!Number.isSafeInteger(c.pieces*qty)))return reason('Quantidade física fora do contrato de composição; nenhum rascunho preparado.');
   const money=(n:number)=>'R$ '+(n/100).toFixed(2).replace('.',',');
   const composition=observed.map(c=>c.label+': '+c.pieces*qty+' un.').join('; ');
   const draft=[
     'RASCUNHO DE PROPOSTA — REVISÃO DO OPERADOR',
     'Produto: '+product.name,
     'Apresentação: '+selected.name+' ['+selected.commercial_unit_label+']',
     'Quantidade comercial: '+qty,
     'Composição física: '+composition,
     'Preço por apresentação: '+money(priced.cents),
     'Subtotal dos produtos: '+money(priced.totalCents),
     'Frete, desconto e pagamento: a definir; total final não calculado.',
     'Prazo e entrega: a confirmar.',
   ].join('\n');
   return reason(draft+'\n\nCONFERÊNCIA INTERNA\n'+evidence+' Capacidade teórica: '+capacity+' apresentações completas. Faixa '+priced.ref.tier+'; tabela vigente desde '+priced.ref.validFrom+(priced.ref.validUntil?' até '+priced.ref.validUntil:'')+'. Revise estoque, embalagem e condições antes de apresentar. Nenhuma reserva, aprovação, envio ou registro de venda; utilize o fluxo oficial após aceite.');
  }else if(request.includeProduction&&request.quantity!==null){
   priceEvidence=' '+await describePresentationProductionPlan(observed,capacity,request.quantity,reader);
  }else if(request.budgetCents!==undefined){
   if(reader.priceRows){
    try{priceEvidence=' '+describePresentationBudgetReference(await reader.priceRows(),product,selected,request.budgetCents,capacity,expanded.map(r=>r.product_id));}
    catch{priceEvidence=' Fonte oficial de preço indisponível; nenhuma alternativa de orçamento calculada.';}
   }else priceEvidence=' Fonte oficial de preço indisponível; nenhuma alternativa de orçamento calculada.';
  }else if(request.includePrice&&request.quantity!==null){
   if(reader.priceRows){
    try{priceEvidence=' '+describePresentationPriceReference(await reader.priceRows(),product,selected,request.quantity,expanded.map(r=>r.product_id));}
    catch{priceEvidence=' Fonte oficial de preço indisponível; nenhum total calculado.';}
   }else priceEvidence=' Fonte oficial de preço indisponível; nenhum total calculado.';
   if(capacity<request.quantity)priceEvidence+=' Mesmo que exista referência de preço, o saldo não comporta toda a solicitação; não apresentar como oferta disponível.';
  }
  return reason(evidence+' Capacidade teórica pelo componente limitante: '+capacity+' apresentações completas.'+quantity+priceEvidence+' Leitura consultiva de doces acabados, não reserva, contagem física, disponibilidade de embalagem ou promessa de entrega. Não somar capacidades de apresentações que compartilham estoque.');
 }catch{return reason('Não foi possível reconciliar integralmente a apresentação e suas fontes de estoque. Nenhuma capacidade foi presumida.');}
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
type ProductionHeader={id:string;product_id:string|null;variant_id:string|null;target_quantity:number|null;status:string;physical_flow_mode:string;scheduled_date:string|null};
type ProductionItem={id:string;production_order_id:string;product_id:string;variant_id:string|null;planned_quantity:number|null};
type ProductionFact={id:string;production_order_id:string;product_id:string;variant_id:string|null;quantity:number|null;status:string};
/** Flat, count-checked reads avoid truncated embedded item/fact arrays; all open OPs
 * are considered because an OP may contain a secondary product/variant.
 */
async function readOpenProductionOrders():Promise<ProductionPlanningOrder[]>{
  const headers=await allRows<ProductionHeader>(()=>db.from('production_orders').select('id,product_id,variant_id,target_quantity,status,physical_flow_mode,scheduled_date',{count:'exact'}).in('status',['aberto','producao']));
  const items:ProductionItem[]=[];const facts:ProductionFact[]=[];
  for(let offset=0;offset<headers.length;offset+=100){
    const ids=headers.slice(offset,offset+100).map(h=>h.id);
    const [i,f]=await Promise.all([
      allRows<ProductionItem>(()=>db.from('production_order_items').select('id,production_order_id,product_id,variant_id,planned_quantity',{count:'exact'}).in('production_order_id',ids)),
      allRows<ProductionFact>(()=>db.from('production_facts').select('id,production_order_id,product_id,variant_id,quantity,status',{count:'exact'}).in('production_order_id',ids)),
    ]);
    items.push(...i);facts.push(...f);
  }
  return headers.map(h=>({...h,items:items.filter(i=>i.production_order_id===h.id),facts:facts.filter(f=>f.production_order_id===h.id)}));
}
async function readProductionPlan(productId:string,variantId:string|null,orders:ProductionPlanningOrder[]):Promise<ProductionPlanSnapshot>{
  const components=await allRows<{id:string}>(()=>{
    const q=db.from('product_components').select('id',{count:'exact'}).eq('product_id',productId);
    return variantId?q.eq('product_variant_id',variantId):q.is('product_variant_id',null);
  });
  return {orders,componentCount:components.length,readAt:new Date().toISOString()};
}
export const lookupRegisteredAvailability=async(question:string):Promise<AvailabilityLookupResult|null>=>{
  let openOrders:Promise<ProductionPlanningOrder[]>|undefined;
  const reader:AvailabilityReader={
    production:async(productId,variantId)=>readProductionPlan(productId,variantId,await (openOrders??=readOpenProductionOrders())),
    priceRows:readOfficialWhatsappPriceRows,
    presentations:()=>allRows<BiscuitPresentation>(()=>db.from('commercial_presentations').select('id,product_id,variant_id,name,commercial_unit_label,conversion_factor,composition_mode,is_active',{count:'exact'}).eq('is_active',true)),
    components:id=>allRows<CatalogComponent>(()=>db.from('commercial_presentation_components').select('id,presentation_id,product_id,variant_id,quantity',{count:'exact'}).eq('presentation_id',id)),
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
