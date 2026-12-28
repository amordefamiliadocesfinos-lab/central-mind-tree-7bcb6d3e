import {useQuery} from '@tanstack/react-query';
import {supabase} from '@/integrations/supabase/client';
import {scopeBusinessQuery} from '@/lib/financial/businessContext';
import {readFinancialPages} from '@/lib/financial/readFinancialPages';
import {readDispatchCategoryIds,readDispatchMovements} from './useOrderDispatchCost';
import {financialMonth,resolveDispatchApplicability} from '@/lib/economic-engine/b4Dispatch';
import {buildHybridReport,cubageFromPackages,estimateFamilyCubage,validateDispatchPolicy,type DispatchPolicy,type HybridOrder,type HybridMovement,type PackageDimension,type PackageLine,type Cubage,type FamilyProfile} from '@/lib/economic-engine/b4Hybrid';
import {singleShopeeOfferKey,resolveShopeeOfferPresentation,partitionEconomicOffers,type CanonicalPresentation} from '@/lib/economic-engine/channelOfferPresentation';
import {separationEconomicScope,separationEconomicKitId,type EconomicKitPresentation} from '@/lib/economic-engine/separationScope';
import {matrixChoiceFromRow,preferredPresentationConfiguration,matrixShippingFamily} from '@/lib/economic-engine/presentationDefaults';
import type {SeparationSourceItem} from '@/lib/orders/separationDisplay';
const db=supabase as any;
const unique=(values:(string|null|undefined)[])=>[...new Set(values.filter((v):v is string=>!!v))];
const localDate=(timestamp:string)=>new Date(timestamp).toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
const pendingCubage: Cubage={liters:null,source:'unknown'};
type PolicyRow={id:string;rule_version:string;parameters:DispatchPolicy};
type OrderRow={id:string;internal_order_number:string|null;order_number:string|null;channel:string;channel_account_id:string|null;marketplace_account:string|null;status:string;operational_status:string;operational_destination:string|null;operational_destination_details:Record<string,unknown>|null;deleted_at:string|null};
type Account={id:string;name:string;is_active:boolean;dispatch_default_mode:unknown;platform:{is_active:boolean;dispatch_default_mode:unknown}|null};
type Observation={id:string;order_id:string;revision:number;volume_count:number|null;materials:unknown};
type Config={id:string;code:string;block:'B3';commercial_presentation_id:string|null;is_zero_confirmed:boolean;notes:string|null};
type ConfigLine={id:string;configuration_id:string;component_product_id:string;component_variant_id:string|null;subcategory:string;quantity:number;incidence:string};
type Entry={id:string;order_id:string|null;description:string|null};
type Route={id:string;name:string;completed_at:string|null};
type Stop={id:string;route_id:string;order_id:string|null;delivered_at:string|null};

function groupBy<T>(rows:T[],key:(r:T)=>string){const m=new Map<string,T[]>();for(const row of rows){const k=key(row);const a=m.get(k)??[];a.push(row);m.set(k,a);}return m;}
function moneyCents(value:number|string|null) {
 if(value===null||!/^\d+(?:\.\d{1,2})?$/.test(String(value)))throw Error('Valor de movimento inválido.');
 const cents=Math.round(Number(value)*100);if(!Number.isSafeInteger(cents)||cents<=0)throw Error('Valor de movimento inválido.');return cents;
}
export async function readDispatchHybrid(month:string,signal?:AbortSignal){
 const period=financialMonth(month+'-01');if(!period)throw Error('Mês inválido.');
 const all=<T extends {id:string}>(query:()=>any)=>readFinancialPages<T>((from,to)=>query().order('id').range(from,to).abortSignal(signal),signal);
 // Chunked IN reads are complete, deterministic and avoid the PostgREST row limit.
 const byIds=async<T extends {id:string}>(ids:string[],q:(chunk:string[])=>any)=>{const result:T[]=[];for(let i=0;i<ids.length;i+=50)result.push(...await all<T>(()=>q(ids.slice(i,i+50))));return result;};
 const [policyRows,categoryIds,separations,routeChoices]=await Promise.all([
  all<PolicyRow>(()=>db.from('economic_rule_versions').select('id,rule_version,parameters',{count:'exact'})
   .eq('engine_key','ope-dispatch-allocation').eq('rule_key','hybrid').eq('marketplace','all').eq('status','active')
   .lte('effective_from',period.start).or('effective_to.is.null,effective_to.gte.'+period.start)),
  readDispatchCategoryIds(signal),
  all<{id:string;order_id:string;finalized_at:string}>(()=>db.from('order_separation').select('id,order_id,finalized_at',{count:'exact'})
   .eq('separation_status','finalized').gte('finalized_at',period.start+'T00:00:00-03:00').lt('finalized_at',period.end+'T00:00:00-03:00')),
  all<Route>(()=>db.from('delivery_routes').select('id,name,completed_at',{count:'exact'}).not('completed_at','is',null)),
 ]);
 if(policyRows.length!==1||!validateDispatchPolicy(policyRows[0].parameters))return {configured:categoryIds.length>0,policy:null,period,report:null,expenseOptions:[],routeChoices,orderCount:separations.length};
 const policy=policyRows[0];
 const movements=categoryIds.length?await readDispatchMovements(categoryIds,period,signal):[];
 const entryIds=unique(movements.map(m=>m.entry_id));
 const [entries,ownedLinks,otherAttributions,routeLinks]=await Promise.all([
  byIds<Entry>(entryIds,c=>scopeBusinessQuery(db.from('financial_entries').select('id,order_id,description',{count:'exact'})).in('id',c).eq('type','pagar').eq('lifecycle_status','active').in('category_id',categoryIds)),
  byIds<{id:string;financial_entry_id:string}>(entryIds,c=>db.from('financial_order_links').select('id,financial_entry_id',{count:'exact'}).in('financial_entry_id',c)),
  byIds<{id:string;financial_entry_id:string}>(entryIds,c=>db.from('economic_financial_attributions').select('id,financial_entry_id',{count:'exact'}).in('financial_entry_id',c)),
  byIds<{id:string;financial_entry_id:string;route_id:string}>(entryIds,c=>db.from('economic_dispatch_route_sources').select('id,financial_entry_id,route_id',{count:'exact'}).in('financial_entry_id',c)),
 ]);
 if(entries.length!==entryIds.length)throw Error('Origem financeira mudou, consulte novamente.');
 const entryById=new Map(entries.map(e=>[e.id,e]));
 const explicit=new Set([...entries.filter(e=>!!e.order_id).map(e=>e.id),...ownedLinks.map(l=>l.financial_entry_id),...otherAttributions.map(l=>l.financial_entry_id)]);
 const routeByEntry=new Map(routeLinks.map(l=>[l.financial_entry_id,l.route_id]));
 if(routeByEntry.size!==routeLinks.length)throw Error('Vínculo de viagem duplicado.');
 const mappedMovements:HybridMovement[]=movements.map(m=>({id:m.id,entryId:m.entry_id,cents:moneyCents(m.value),directlyLinked:explicit.has(m.entry_id),routeId:routeByEntry.get(m.entry_id)??null}));
 const expenseOptions=entries.filter(e=>!explicit.has(e.id)).map(e=>({id:e.id,description:e.description??'Despesa de deslocamento',routeId:routeByEntry.get(e.id)??null,cents:mappedMovements.filter(m=>m.entryId===e.id).reduce((s,m)=>s+m.cents,0)}));
 const routesUsed=unique(mappedMovements.filter(m=>!m.directlyLinked).map(m=>m.routeId));
 const stops=await byIds<Stop>(routesUsed,c=>db.from('delivery_stops').select('id,route_id,order_id,delivered_at',{count:'exact'}).in('route_id',c));
 const completed=new Set(routeChoices.map(r=>r.id));
 const stopsByRoute=groupBy(stops,s=>s.route_id);
 // No automatic route by date or approximate address. Explicit association plus
 // completed route and actual stop evidence are mandatory for a trip pool.
 const verifiedRoutes=new Map<string,Stop[]>();
 for(const id of routesUsed){const list=stopsByRoute.get(id)??[];if(completed.has(id)&&list.length&&list.every(s=>!!s.order_id&&!!s.delivered_at)&&new Set(list.map(s=>s.order_id)).size===list.length)verifiedRoutes.set(id,list);}
 const orderIds=unique([...separations.map(s=>s.order_id),...[...verifiedRoutes.values()].flat().map(s=>s.order_id)]);
 const [orders,observations,items,configs]=await Promise.all([
  byIds<OrderRow>(orderIds,c=>db.from('orders').select('id,internal_order_number,order_number,channel,channel_account_id,marketplace_account,status,operational_status,operational_destination,operational_destination_details,deleted_at',{count:'exact'}).in('id',c)),
  byIds<Observation>(orderIds,c=>db.from('order_preparation_observations').select('id,order_id,revision,volume_count,materials',{count:'exact'}).in('order_id',c)),
  byIds<SeparationSourceItem&{order_id:string}>(orderIds,c=>db.from('order_items').select('id,order_id,product_id,variant_id,quantity,notes,commercial_group_id,commercial_presentation_id,commercial_unit_label,commercial_quantity,commercial_conversion_factor,physical_unit_label,product:products(name,unit),variant:product_variants(variant_name,unit)',{count:'exact'}).in('order_id',c)),
  all<Config>(()=>db.from('economic_cost_configurations').select('id,code,block,commercial_presentation_id,is_zero_confirmed,notes',{count:'exact'}).eq('block','B3').eq('is_active',true)),
 ]);
 if(orders.length!==orderIds.length)throw Error('Pedidos não visíveis ou incompletos no período.');
 const [accounts,configLines,presentations,mappings]=await Promise.all([
  byIds<Account>(unique(orders.map(o=>o.channel_account_id)),c=>db.from('channel_accounts').select('id,name,is_active,dispatch_default_mode,platform:digital_platforms!channel_accounts_platform_id_fkey(is_active,dispatch_default_mode)',{count:'exact'}).in('id',c)),
  byIds<ConfigLine>(configs.map(c=>c.id),c=>db.from('economic_cost_configuration_components').select('id,configuration_id,component_product_id,component_variant_id,subcategory,quantity,incidence',{count:'exact'}).in('configuration_id',c)),
  byIds<CanonicalPresentation>(unique(items.map(i=>i.product_id)),c=>db.from('commercial_presentations').select('id,product_id,variant_id,name,commercial_unit_label,conversion_factor,is_active,composition_mode,components:commercial_presentation_components(product_id,variant_id,quantity)',{count:'exact'}).in('product_id',c).eq('is_active',true)),
  byIds<any>(unique([...groupBy(items,i=>i.order_id).values()].map(rows=>singleShopeeOfferKey(rows)?.mappingId)),c=>db.from('marketplace_product_mappings').select('id,marketplace,marketplace_account,channel_account_id,product_id,variant_id,physical_multiplier',{count:'exact'}).in('id',c).eq('marketplace','shopee')),
 ]);
 const mappingComponents=await byIds<any>(mappings.map(m=>m.id),c=>db.from('marketplace_product_mapping_items').select('id,mapping_id,product_id,variant_id,physical_multiplier,position',{count:'exact'}).in('mapping_id',c));
 const external=configLines.filter(l=>['B3.CAIXA','B3.ENVELOPE'].includes(l.subcategory)&&l.incidence==='I-P'&&!!l.component_product_id);
 const externalProducts=new Set(external.map(l=>l.component_product_id));
 const [products,variants]=await Promise.all([
  byIds<any>([...externalProducts],c=>db.from('products').select('id,width_cm,height_cm,length_cm',{count:'exact'}).in('id',c)),
  byIds<any>(unique(external.map(e=>e.component_variant_id)),c=>db.from('product_variants').select('id,product_id,width_cm,height_cm,length_cm',{count:'exact'}).in('id',c)),
 ]);
 const productById=new Map(products.map(p=>[p.id,p])),variantById=new Map(variants.map(v=>[v.id,v]));
 const dimensions:PackageDimension[]=[];
 for(const l of external){if(dimensions.some(d=>d.productId===l.component_product_id&&d.variantId===l.component_variant_id))continue;
   const dimension=l.component_variant_id?variantById.get(l.component_variant_id):productById.get(l.component_product_id);
   if(!dimension||(l.component_variant_id&&dimension.product_id!==l.component_product_id))continue;
   dimensions.push({productId:l.component_product_id,variantId:l.component_variant_id,kind:l.subcategory==='B3.CAIXA'?'box':'envelope',widthCm:dimension.width_cm,heightCm:dimension.height_cm,lengthCm:dimension.length_cm});
 }
 const itemGroups=groupBy(items,i=>i.order_id),observationGroups=groupBy(observations,o=>o.order_id),mappingGroups=groupBy(mappingComponents,m=>m.mapping_id);
 const accountById=new Map(accounts.map(a=>[a.id,a])),orderById=new Map(orders.map(o=>[o.id,o])),mappingById=new Map(mappings.map(m=>[m.id,m]));
 const choices=configs.map(matrixChoiceFromRow);
 const unitByProduct=new Map<string,Set<string>>();for(const i of items){const unit=i.physical_unit_label??i.variant?.unit??i.product?.unit; if(unit){const u=unitByProduct.get(i.product_id)??new Set<string>();u.add(unit);unitByProduct.set(i.product_id,u);}}
 const familyProfiles:FamilyProfile[]=[];
 for(const cp of presentations){const factor=Number(cp.conversion_factor),family=matrixShippingFamily({productId:cp.product_id,physicalPerPresentation:factor},cp.id);if(!family||!['A','T','P'].includes(family[0]))continue;
  const units=unitByProduct.get(cp.product_id);if(!units||units.size!==1)continue;const unit=[...units][0];if(!['un','g'].includes(unit))continue;
  const id=preferredPresentationConfiguration(choices,'B3',cp.id,1,{channel:'shopee',destination:null},{productId:cp.product_id,physicalPerPresentation:factor});const cfg=configs.find(c=>c.id===id);if(!cfg||cfg.notes?.includes('[B3-EMBALAGEM-NAO-INFORMADA]'))continue;
  const lines=external.filter(l=>l.configuration_id===id).map(l=>({productId:l.component_product_id,variantId:l.component_variant_id,quantity:Number(l.quantity)}));const v=cubageFromPackages(lines,dimensions,policy.parameters,'matrix_estimate');
  if(v.liters!==null&&!familyProfiles.some(p=>p.productId===cp.product_id&&p.physical===factor&&p.unit===unit&&p.liters===v.liters))familyProfiles.push({productId:cp.product_id,unit,physical:factor,liters:v.liters});}
 function familyEstimate(o:OrderRow){return estimateFamilyCubage((itemGroups.get(o.id)??[]).map(i=>({productId:i.product_id,unit:i.physical_unit_label??i.variant?.unit??i.product?.unit??null,quantity:Number(i.quantity)})),familyProfiles);}
 function estimateFor(o:OrderRow):Cubage{
  const history=(observationGroups.get(o.id)??[]).sort((a,b)=>b.revision-a.revision);
  const observation=history[0];
  // Latest revision is authoritative. Only external package identities count.
  if(observation&&Array.isArray(observation.materials)){
    const observed:PackageLine[]=observation.materials.filter((m:any)=>m?.block==='B3'&&externalProducts.has(m.product_id))
     .map((m:any)=>({productId:m.product_id,variantId:m.variant_id??null,quantity:Number(m.quantity)}));
    const c=cubageFromPackages(observed,dimensions,policy.parameters,'observed_packaging',observation.volume_count);
    if(c.liters!==null)return c;
  }
  const group=partitionEconomicOffers(itemGroups.get(o.id)??[],o.channel);
  if(!group||group.length!==1)return pendingCubage;
  let source=group[0].items;
  if(o.channel==='shopee'&&source.every(i=>!i.commercial_presentation_id)){
    const key=singleShopeeOfferKey(source),mapping=key?mappingById.get(key.mappingId):null;
    if(!mapping||(mapping.channel_account_id?mapping.channel_account_id!==o.channel_account_id:!mapping.marketplace_account||mapping.marketplace_account!==o.marketplace_account))return pendingCubage;
    const resolved=resolveShopeeOfferPresentation(source,{...mapping,components:mappingGroups.get(mapping.id)??[]},presentations);
    if(resolved.status!=='matched')return pendingCubage;
    source=resolved.items;
  }
  const kitId=separationEconomicKitId(source),kit=kitId?presentations.find(p=>p.id===kitId):null;
  const scope=separationEconomicScope(source,kit as EconomicKitPresentation|null);
  if(!scope.ready||!presentations.some(p=>p.id===scope.presentationId&&p.is_active&&p.product_id===scope.productId))return pendingCubage;
  const id=preferredPresentationConfiguration(choices,'B3',scope.presentationId,scope.commercialQuantity,{channel:o.channel,destination:o.operational_destination},{productId:scope.productId,physicalPerPresentation:scope.physicalQuantity/scope.commercialQuantity});
  const cfg=configs.find(c=>c.id===id);
  if(!cfg||cfg.notes?.includes('[B3-EMBALAGEM-NAO-INFORMADA]'))return pendingCubage;
  const packageLines=external.filter(l=>l.configuration_id===id).map(l=>({productId:l.component_product_id,variantId:l.component_variant_id,quantity:Number(l.quantity)}));
  return cubageFromPackages(packageLines,dimensions,policy.parameters,'matrix_estimate',observation?.volume_count);
 }
 const cubageCache=new Map<string,Cubage>();
 function row(o:OrderRow,date:string,confirmedRoute=false):HybridOrder{
  const account=o.channel_account_id?accountById.get(o.channel_account_id):null;
  const mode=resolveDispatchApplicability({destination:o.operational_destination,orderMode:o.operational_destination_details?.dispatch_mode,
    accountMode:account?.dispatch_default_mode,accountActive:!!account?.is_active,platformMode:account?.platform?.dispatch_default_mode,
    platformActive:!!account?.platform?.is_active,orderStatus:o.status,operationalStatus:'finalized',allowFinalizedEstimate:true});
  const eligibility=o.deleted_at||o.status==='cancelado'||o.operational_status==='cancelled'||mode.eligibility==='pickup'||mode.eligibility==='no_company_trip'?'excluded':(!confirmedRoute&&o.operational_status!=='finalized')?'uncertain':mode.eligibility==='candidate'||confirmedRoute?'eligible':'uncertain';
  if(!cubageCache.has(o.id)&&eligibility==='eligible'){const exact=estimateFor(o);cubageCache.set(o.id,exact.liters===null?familyEstimate(o):exact);}
  return {id:o.id,reference:o.internal_order_number??o.order_number??o.id,channel:o.channel,account:account?.name??'Sem conta',date,cubage:cubageCache.get(o.id)??pendingCubage,eligibility};
 }
 // Internal separation finalization is only a proxy for dispatch-date coverage.
 // Never label this cash-based monthly reference as actual trip or true order cost.
 const monthlyOrders=separations.map(s=>row(orderById.get(s.order_id)!,localDate(s.finalized_at)));
 const routeOrders=new Map<string,HybridOrder[]>();
 for(const [routeId,list] of verifiedRoutes)routeOrders.set(routeId,list.map(s=>row(orderById.get(s.order_id!)!,localDate(s.delivered_at!),true)));
 return {configured:categoryIds.length>0,policy,period,report:buildHybridReport(mappedMovements,monthlyOrders,routeOrders,policy.parameters),expenseOptions,routeChoices,orderCount:monthlyOrders.length};
}
export function useDispatchHybrid(month:string,enabled=true){
 return useQuery({queryKey:['dispatch-hybrid',month],queryFn:({signal})=>readDispatchHybrid(month,signal),enabled:enabled&&/^\d{4}-(0[1-9]|1[0-2])$/.test(month),staleTime:60_000});
}
export async function updateDispatchAllocationPolicy(policy:DispatchPolicy){
 if(!validateDispatchPolicy(policy))throw Error('Parâmetros inválidos.');
 const {error}=await db.rpc('ope_b4_set_dispatch_policy',{p_fixed_pct:policy.fixedPct,p_envelope_depth_cm:policy.envelopeDepthCm,p_fallback_order_liters:policy.fallbackOrderLiters});
 if(error)throw Error(error.message);
}
export async function linkDispatchExpenseRoute(entryId:string,routeId:string|null){
 const {error}=await db.rpc('ope_b4_link_dispatch_route',{p_entry_id:entryId,p_route_id:routeId});
 if(error)throw Error(error.message);
}
