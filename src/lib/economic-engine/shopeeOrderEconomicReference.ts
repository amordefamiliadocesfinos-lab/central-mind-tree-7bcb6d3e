import {resolveB1Evidence,type B1EvidenceBom,type B1EvidenceProcess} from './b1Evidence';
import {normalizeB1ForOrder,buildGeneralEconomicSnapshot,type GeneralEconomicSnapshot} from './snapshot';
import {resolveCostReference,catalogCostCandidates} from './costReference';
import {acquisitionReference,type Acquisition} from '../financial/industrialEvidence';
import type {PackCatalog} from './b1PackConversion';
import {resolveHistoricalShopeeRegime,type EconomicRuleCandidate} from './rre';
import {calculateShopeeAdapterScenario,resolveShopeeTsiBand} from './shopeeAdapter';
import type {EconomicComponent,EconomicBlock} from './domain';
import {parseImportedCommercialItem,commercialOffersForOrder,type ImportedShopeeItem} from './shopeeOrderCommercialEvidence';

export type RefOrder={id:string;order_date:string;channel:string;channel_account_id:string|null;total_value:number|string|null;deleted_at:string|null};
export type RefProduct={id:string;name:string;is_manufactured:boolean;variation_mode:string;unit:string|null;cost:number|null;is_active:boolean;deleted_at:string|null};
export type RefVariant={id:string;product_id:string;variant_name?:string|null;unit:string|null;cost_override:number|null;is_active:boolean;attributes:Record<string,unknown>|null};
export type RefSources={products:RefProduct[];variants:RefVariant[];bom:(B1EvidenceBom&{product_id:string})[];processes:(B1EvidenceProcess&{product_id:string})[];purchases:Acquisition[];packCatalog:PackCatalog|null;rules:EconomicRuleCandidate[];cutoff:string};
import type {B2B3Reference} from './shopeeOrderB2B3Reference';
export type RefEstimate={b2b3?:B2B3Reference;presentationProductName?:string|null;orderId:string;gross:number|null;b1Known:number|null;b5Base:number|null;baseRepasse:number|null;knownBalance:number|null;knownLines:number;itemCount:number;commercialCount:number;commercialGross:number|null;tariffReason:string;tariffStatus:'base_only'|'pending';tariffRuleStatus:'valid'|'expired'|'missing';b1Complete:boolean;pendingBlocks:EconomicBlock[];snapshot:GeneralEconomicSnapshot|null;cutoff:string;details:{name:string;quantity:number;unit:string;known:number|null;complete:boolean;reason:string|null}[]};
const num=(v:unknown)=>typeof v==='number'||typeof v==='string'?Number(v):NaN;
const positive=(v:unknown)=>Number.isFinite(num(v))&&num(v)>0;
const isKnown=(c:EconomicComponent)=>c.knowledgeState==='KNOWN'&&c.amount!==null&&['APPLICABLE_WITH_VALUE','PROVEN_ZERO'].includes(c.costState);
const round=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
const placeholder=(block:EconomicBlock,key:string,reason:string):EconomicComponent=>({id:key,economicKey:key,block,itemName:reason,amount:null,currency:'BRL',numericNature:'FUTURE_UNDEFINED',costState:'APPLICABLE_VALUE_PENDING',knowledgeState:'UNKNOWN',incidence:'I-T',sourceDomain:'Gerencial',sourceEntity:'order_reference',notes:reason});
const namespace=(rows:EconomicComponent[],key:string)=>rows.map(c=>({...c,id:key+':'+c.id,economicKey:key+':'+c.economicKey}));
export function orderEconomicReference(order:RefOrder,items:ImportedShopeeItem[],sources:RefSources):RefEstimate{
 const gross=positive(order.total_value)?round(num(order.total_value)):null;
 const result:RefEstimate={orderId:order.id,gross,b1Known:null,b5Base:null,baseRepasse:null,knownBalance:null,knownLines:0,itemCount:items.length,commercialCount:0,commercialGross:null,tariffReason:'Regra de tarifa ainda não resolvida.',tariffStatus:'pending',tariffRuleStatus:'missing',b1Complete:false,pendingBlocks:['B1','B2','B3','B4','B5','B6','B7','B8','B9'],snapshot:null,cutoff:sources.cutoff,details:[]};
 if(order.deleted_at||order.channel!=='shopee'||!order.channel_account_id||gross===null||!items.length||items.some(i=>i.order_id!==order.id)||new Set(items.map(i=>i.id)).size!==items.length)return result;
 const components:EconomicComponent[]=[];
 const commercial=commercialOffersForOrder(items);
 result.commercialCount=commercial.offers.length;result.commercialGross=commercial.externalTotal;
 const ruleChecks=(commercial.offers.length?commercial.offers.map(o=>o.mappingId):[null]).map(id=>resolveHistoricalShopeeRegime({rules:sources.rules,channelAccountId:order.channel_account_id,effectiveAt:order.order_date,offerMappingId:id}));
 result.tariffRuleStatus=ruleChecks.every(r=>r.regime&&!r.missing.includes('validity'))?'valid':ruleChecks.some(r=>!r.regime)?'missing':'expired';
 // A line with zero price may be a physical part of a paid offer. Its cost still counts.
 const seenPhysical=new Set<string>();
 for(const it of items){
  const meta=parseImportedCommercialItem(it),p=sources.products.find(x=>x.id===it.product_id),v=it.variant_id?sources.variants.find(x=>x.id===it.variant_id):null;
  const unit=v?.unit??p?.unit??'',qty=num(it.quantity);
  const unique=meta?[meta.mappingId,meta.itemId,meta.modelId,meta.position].join(':'):'';
  const valid=!!meta&&!!unique&&!seenPhysical.has(unique)&&!!p&&p.is_active&&!p.deleted_at&&!!unit&&Number.isSafeInteger(qty)&&qty>0&&
    (it.variant_id?p.variation_mode==='variacoes_fisicas'&&!!v&&v.is_active&&v.product_id===p.id:p.variation_mode==='sem_variacao');
  if(unique)seenPhysical.add(unique);
  let cs:EconomicComponent[]=[];
  if(!valid||!p){cs=[placeholder('B1','invalid:'+it.id,'Identidade ou quantidade física sem confirmação')];}
  else if(p.is_manufactured){
   const b1=resolveB1Evidence({productId:p.id,variantId:it.variant_id,bom:sources.bom.filter(x=>x.product_id===p.id),processes:sources.processes.filter(x=>x.product_id===p.id),purchases:sources.purchases,cutoff:sources.cutoff,lossMode:'unknown',packCatalog:sources.packCatalog});
   cs=normalizeB1ForOrder(b1.components,qty);
  }else{
   const ref=acquisitionReference(sources.purchases,p.id,it.variant_id,unit,sources.cutoff);
   const rc=resolveCostReference({latestPurchase:ref?{source:'latest_purchase',unitCost:ref.cost,sourceId:ref.sourceId}:null,...catalogCostCandidates({productId:p.id,variantId:it.variant_id,unit,masterUnit:p.unit,masterCost:p.cost,variantCost:v?.cost_override})});
   const known=rc.unitCost!==null&&['latest_purchase','variant_override'].includes(rc.source);
   cs=[known?{id:'acquired:'+p.id,economicKey:'acquired:'+p.id+':'+(it.variant_id??'base'),block:'B1',subcategory:'B1.1',itemName:p.name,amount:rc.unitCost!*qty,currency:'BRL',unit:'pedido',effect:'COST',numericNature:'DERIVED',costState:'APPLICABLE_WITH_VALUE',knowledgeState:'KNOWN',incidence:'I-T',sourceDomain:'Compras',sourceEntity:rc.source==='latest_purchase'?'purchase_order_items':'product_variants',sourceId:rc.sourceId??null,quantity:qty,notes:'Referência de aquisição atual, não custo de lote realizado.'}:placeholder('B1','acquired:'+p.id,'Compra ou custo de variante atual não comprovado')];
  }
  cs=namespace(cs,it.id);components.push(...cs);
  const known=cs.filter(isKnown);const partial=known.length?round(known.reduce((n,c)=>n+(c.amount??0),0)):null;
  if(partial!==null)result.knownLines++;
  result.details.push({name:(p?.name??'Produto não identificado')+(v?.variant_name?' · '+v.variant_name:''),quantity:qty,unit,known:partial,complete:cs.length>0&&cs.every(c=>isKnown(c)||c.costState==='NOT_APPLICABLE'),reason:!valid?'Identidade física a revisar':partial===null?'Custo atual não resolvido':null});
 }
 // B5 simulated only if commercial grouping exactly matches the order gross AND
 // the already-versioned RRE is valid at that order date. Never apply expired rules.
 let fees:EconomicComponent[]=[];let estimatedNet=0;let tariffReason='';
 if(commercial.externalTotal===null||commercial.ambiguous||commercial.invalid)tariffReason='Composição comercial incompleta ou ambígua.';
 else if(Math.round(commercial.externalTotal*100)!==Math.round(gross*100))tariffReason='Preço comercial do canal difere do total registrado; conferir descontos/subsídios.';
 else for(const offer of commercial.offers){
  const resolution=resolveHistoricalShopeeRegime({rules:sources.rules,channelAccountId:order.channel_account_id,effectiveAt:order.order_date,presentationFactor:offer.physicalVolume/offer.q,offerMappingId:offer.mappingId});
  const rule=resolution.regime;
  if(!rule||resolution.missing.includes('validity')){tariffReason=rule?'Regra de tarifas fora da vigência do pedido.':'Sem regra de tarifa para a loja.';break;}
  if(![rule.commissionPct,rule.transactionPct,rule.servicePct].every(v=>Number.isFinite(v)&&v>=0&&v<=100)||!resolveShopeeTsiBand(offer.price,rule)){tariffReason='Faixa ou taxas da regra incompletas.';break;}
  const adapter=calculateShopeeAdapterScenario({channelAccountId:order.channel_account_id,offerMappingId:offer.mappingId,unitPrice:offer.price,q:offer.q,presentation:offer.physicalVolume/offer.q,adsPct:0,affiliatePct:0,retMCharges:0,retMBenefits:0,costPerUnit:0,targetMarginPct:30,baselinePrice:offer.price,policy:rule,rule:{engineVersion:rule.engineVersion,ruleVersion:rule.ruleVersion,effectiveFrom:rule.observedFrom,effectiveTo:rule.observedTo,sourceRefs:rule.sourceRefs,confidence:resolution.confidence,warnings:resolution.warnings}});
  if(adapter.components.some(c=>!isKnown(c))||adapter.scenario.result.repasse<0){tariffReason='Simulação da tarifa-base incompleta.';break;}
  fees.push(...namespace(adapter.components,'offer:'+offer.mappingId));estimatedNet+=adapter.scenario.result.repasse;
 }
 if(!tariffReason&&fees.length){
  components.push(...fees);result.tariffStatus='base_only';
  result.b5Base=round(fees.reduce((n,c)=>n+(c.amount??0),0));result.baseRepasse=round(estimatedNet);
  result.tariffReason='Regra-base vigente simulada; Ads, afiliados, ajustes e demais fatores do pedido ainda não comprovados.';
  components.push(placeholder('B5','extra-b5','Ads, afiliados, subsídios e demais ajustes não comprovados'));
 }else {result.tariffReason=tariffReason||'Sem regra de tarifa vigente.';components.push(placeholder('B5','missing-b5',result.tariffReason));}
 const snapshot=buildGeneralEconomicSnapshot({components,revenue:{amount:gross,currency:'BRL',numericNature:'OBSERVED_CURRENT',sourceDomain:'Operações',sourceEntity:'orders',sourceId:order.id},pendingBlocks:{B2:'Apresentação comercial não precificada por pedido',B3:'Preparação e expedição ainda não vinculadas',B4:'Logística pendente',B6:'Custos financeiros/fiscais pendentes',B7:'Ocorrências e perdas pendentes',B8:'Estrutura pendente',B9:'Capital pendente'}});
 result.snapshot=snapshot;result.b1Known=components.some(c=>c.block==='B1'&&isKnown(c))?round(snapshot.blocks.B1.knownNetAmount):null;
 result.b1Complete=snapshot.blocks.B1.completeness==='COMPLETE';
 result.knownBalance=components.some(isKnown)&&snapshot.contribution.knownContribution!==null?round(snapshot.contribution.knownContribution):null;
 result.pendingBlocks=(Object.keys(snapshot.blocks) as EconomicBlock[]).filter(k=>snapshot.blocks[k].completeness!=='COMPLETE');
 return result;
}

