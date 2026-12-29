import {partitionEconomicOffers,singleShopeeOfferKey,resolveShopeeOfferPresentation,summarizeOfferB2,type CanonicalPresentation,type OfferB2Summary} from './channelOfferPresentation';
import {separationEconomicScope,type EconomicKitPresentation} from './separationScope';
import {buildConfiguredBlockComponents,configurationOccurrencesForScope,matchesEconomicConfigurationScope,type EconomicConfiguration,type EconomicConfigurationLine} from './configuration';
import {preferredPresentationConfiguration,pendingMatrixB3Costs,hasConvertedTapeLine,type PrintReference} from './presentationDefaults';
import {composeEconomicResult} from './composer';
import {preparationEvidence,type PreparationObservation} from './preparationEvidence';
import type {Acquisition} from '../financial/industrialEvidence';
import type {SeparationSourceItem} from '../orders/separationDisplay';
export type ReferenceBlock={known:number|null;complete:boolean;source:'matrix'|'observation'|'pending'};
export type B2B3Reference={b2:ReferenceBlock;b3:ReferenceBlock;offers:number;matched:number;singlePresentation?:{id:string;name:string;productId:string}};
type Mapping=Parameters<typeof resolveShopeeOfferPresentation>[1]&{channel_account_id:string|null;marketplace_account:string|null};
type Order={id:string;channel:string;channel_account_id:string|null;marketplace_account:string|null;operational_destination:string|null};
type Sources={mappings:Mapping[];presentations:CanonicalPresentation[];configurations:EconomicConfiguration[];lines:Record<string,EconomicConfigurationLine[]>;observations:PreparationObservation[];purchases:Acquisition[];b1Materials:Set<string>;printReference?:PrintReference|null};
type Scope=Extract<ReturnType<typeof separationEconomicScope>,{ready:true}>;
const pending=():ReferenceBlock=>({known:null,complete:false,source:'pending'});
const identity=(product:string,variant:string|null|undefined)=>product+':'+(variant??'base');
const blockSummary=(b:ReturnType<typeof composeEconomicResult>['blocks']['B2'],source:ReferenceBlock['source']):ReferenceBlock=>({known:b.completeness!=='BLOCKED'&&b.countedComponentIds.length&&Number.isFinite(b.knownNetAmount)&&b.knownNetAmount>=0?b.knownNetAmount:null,complete:b.completeness==='COMPLETE'&&b.countedComponentIds.length>0,source});
export function orderB2B3Reference(order:Order,items:SeparationSourceItem[],sources:Sources):B2B3Reference{
 const result:B2B3Reference={b2:pending(),b3:pending(),offers:0,matched:0};
 // Only Shopee legacy mappings use source-specific inference. Other channels
 // require persisted canonical presentation/group identities through the same scope verifier.
 if(!['shopee','mercado_livre','whatsapp','direto','ecommerce','marketplace'].includes(order.channel)||(['shopee','mercado_livre'].includes(order.channel)&&!order.channel_account_id))return result;
 const groups=partitionEconomicOffers(items,order.channel);
 if(!groups)return result;
 result.offers=groups.length;
 const scopes:(Scope|null)[]=groups.map(g=>{
  let projected=g.items;
  let p:CanonicalPresentation|undefined;
  if(g.items.every(i=>!i.commercial_presentation_id)){
   const evidence=singleShopeeOfferKey(g.items);
   const m=sources.mappings.find(x=>x.id===evidence?.mappingId);
   if(!m||(m.channel_account_id?m.channel_account_id!==order.channel_account_id:!m.marketplace_account||m.marketplace_account!==order.marketplace_account))return null;
   const match=resolveShopeeOfferPresentation(g.items,m,sources.presentations);
   if(match.status!=='matched')return null;
   projected=match.items;p=match.presentation;
  }else{
   p=sources.presentations.find(x=>x.id===g.items[0].commercial_presentation_id&&x.is_active);
   if(!p||g.items.some(i=>i.commercial_presentation_id!==p!.id))return null;
  }
  const scope=separationEconomicScope(projected,p.composition_mode==='composite'?p as EconomicKitPresentation:null);
  if(!scope.ready||scope.productId!==p.product_id||scope.variantId!==p.variant_id||scope.physicalQuantity/scope.commercialQuantity!==Number(p.conversion_factor))return null;
  if(scope.kind==='single'&&p.composition_mode!=='single')return null;
  return scope;
 });
 result.matched=scopes.filter(Boolean).length;
 if(scopes.length===1&&scopes[0]){
  const presentation=sources.presentations.find(p=>p.id===scopes[0]!.presentationId);
  if(presentation)result.singlePresentation={id:presentation.id,name:presentation.name,productId:presentation.product_id};
 }
 const b2MaterialIds=new Set<string>();
 const config=(scope:Scope,block:'B2'|'B3')=>{
  const options=sources.configurations.filter(c=>c.productId===scope.productId&&matchesEconomicConfigurationScope(c,{variantId:scope.variantId,commercialPresentationId:scope.presentationId,isCompositeKit:scope.kind==='kit'}));
  const selected=preferredPresentationConfiguration(options,block,scope.presentationId,scope.commercialQuantity,{channel:order.channel,destination:order.operational_destination},{productId:scope.productId,physicalPerPresentation:scope.physicalQuantity/scope.commercialQuantity});
  const c=options.find(x=>x.id===selected);
  if(!c)return pending();
  const lines=sources.lines[c.id]??[];
  // Don't count a material again if its B1 BOM or the other reference block already covers it.
  if(lines.some(l=>sources.b1Materials.has(identity(l.componentProductId,l.componentVariantId))||block==='B3'&&b2MaterialIds.has(identity(l.componentProductId,l.componentVariantId))))return pending();
  if(block==='B2')for(const l of lines)b2MaterialIds.add(identity(l.componentProductId,l.componentVariantId));
  const components=[...buildConfiguredBlockComponents({configuration:c,lines,occurrences:configurationOccurrencesForScope(block,scope.commercialQuantity,null,true)}),...pendingMatrixB3Costs(c,hasConvertedTapeLine(lines),{rate:sources.printReference??null,lines})];
  return blockSummary(composeEconomicResult({components}).blocks[block],'matrix');
 };
 const summaries:OfferB2Summary[]=scopes.map(scope=>{const b=scope?config(scope,'B2'):pending();return {known:b.known,amount:b.complete?b.known:null};});
 const total=summarizeOfferB2(summaries);
 result.b2={known:total.known,complete:total.amount!==null,source:total.known!==null?'matrix':'pending'};
 // The latest observation is a single order-level record; it supersedes the B3
 // simulated profile, never adds to it. Material quantity is observed; cost is a reference.
 const observations=sources.observations.filter(o=>o.order_id===order.id).sort((a,b)=>b.revision-a.revision);
 const obs=observations[0];
 if(obs){
  if(!Array.isArray(obs.materials)||!Number.isFinite(Date.parse(obs.observed_at))||observations[1]?.revision===obs.revision)return result;
  const materials=obs.materials.filter(m=>m.block==='B3');
  if(materials.some(m=>sources.b1Materials.has(identity(m.product_id,m.variant_id))||b2MaterialIds.has(identity(m.product_id,m.variant_id))))return result;
  if(materials.length)result.b3=blockSummary(preparationEvidence({...obs,materials},sources.purchases).blocks.B3,'observation');
 }else if(scopes.length===1&&scopes[0]){
  result.b3=config(scopes[0],'B3');
 }
 return result;
}
