// Reference allocation only. No financial or inventory writer.
export type DispatchPolicy={fixedPct:number;envelopeDepthCm:number|null;fallbackOrderLiters:number|null};
export type Cubage={liters:number|null;source:'observed_packaging'|'matrix_estimate'|'envelope_estimate'|'family_estimate'|'policy_estimate'|'unknown'};
export type PackageLine={productId:string;variantId:string|null;quantity:number};
export type PackageDimension={productId:string;variantId:string|null;kind:'box'|'envelope';widthCm:unknown;heightCm:unknown;lengthCm:unknown};
export type HybridOrder={id:string;reference:string;channel:string;account:string;date:string;routeId?:string|null;cubage:Cubage;eligibility:'eligible'|'excluded'|'uncertain'};
// One exclusive financial source in the selected economic pool; an entry is
// counted once, regardless of how many later bank/card settlement movements exist.
export type HybridMovement={id:string;entryId:string;cents:number;routeId:string|null;directlyLinked:boolean};
export type DispatchEconomicEntry={id:string;order_id:string|null;description:string|null;value:number|string|null;competence_date:string|null;import_transaction_date:string|null;issue_date:string|null;import_source:string|null};
export type DispatchExpenseDateSource='competence'|'import_transaction'|'issue';
export type DatedDispatchExpense=DispatchEconomicEntry&{date:string;dateSource:DispatchExpenseDateSource;cents:number};
const validDate=(d:string|null)=>!!d&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
function expenseCents(value:number|string|null):number|null{
 if(value===null||!/^\d+(?:\.\d{1,2}0*)?$/.test(String(value)))return null;
 const v=Math.round(Number(value)*100);return Number.isSafeInteger(v)&&v>0?v:null;
}
/** Competence is authoritative. A structured imported transaction date is a
 * documentary-date reference when competence is absent; issue date is the
 * final explicit reference. Never use due date, bank movement or free text. */
export function selectDispatchEconomicExpenses(entries:readonly DispatchEconomicEntry[],period:{start:string;end:string}){
 if(!validDate(period.start)||!validDate(period.end)||period.start>=period.end||new Set(entries.map(e=>e.id)).size!==entries.length||entries.some(e=>!e.id))throw Error('Base econômica de deslocamento inválida.');
 const selected:DatedDispatchExpense[]=[];
 let undatedCount=0,undatedCents=0,invalidCount=0;
 const sourceCounts={competence:0,import_transaction:0,issue:0};
 for(const e of entries){
  const cents=expenseCents(e.value);
  const dateSource:DispatchExpenseDateSource|null=e.competence_date!==null?'competence':e.import_source&&e.import_transaction_date!==null?'import_transaction':e.issue_date!==null?'issue':null;
  const date=dateSource==='competence'?e.competence_date:dateSource==='import_transaction'?e.import_transaction_date:dateSource==='issue'?e.issue_date:null;
  if(!dateSource||date===null||!validDate(date)){
   undatedCount++;if(cents!==null)undatedCents+=cents;else invalidCount++;
   continue;
  }
  if(date<period.start||date>=period.end)continue;
  if(cents===null){invalidCount++;continue;}
  selected.push({...e,date,dateSource,cents});sourceCounts[dateSource]++;
 }
 return {selected,sourceCounts,undatedCount,undatedCents,invalidCount,totalCents:selected.reduce((n,e)=>n+e.cents,0)};
}
export const OPE_ENVELOPE_ID='b865c95d-9a36-4580-bbb4-2e483019acc8';
const positive=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const numeric=(n:unknown)=>n===null||n===undefined||n===''?NaN:Number(n);
const unknown=():Cubage=>({liters:null,source:'unknown'});
export function validateDispatchPolicy(p:DispatchPolicy):boolean{
 return Number.isInteger(p.fixedPct)&&p.fixedPct>=0&&p.fixedPct<=100&&
  (p.envelopeDepthCm===null||positive(p.envelopeDepthCm)&&p.envelopeDepthCm<=100)&&
  (p.fallbackOrderLiters===null||positive(p.fallbackOrderLiters)&&p.fallbackOrderLiters<=100000);
}
export function cubageFromPackages(lines:readonly PackageLine[],catalog:readonly PackageDimension[],policy:DispatchPolicy,source:'observed_packaging'|'matrix_estimate',volumeCount?:number|null):Cubage{
 if(!lines.length)return unknown();
 let liters=0,count=0,estimatedEnvelope=false;
 for(const line of lines){
   if(!Number.isSafeInteger(line.quantity)||line.quantity<1)return unknown();
   const exact=catalog.filter(c=>c.productId===line.productId&&c.variantId===line.variantId);
   if(exact.length!==1)return unknown();
   const p=exact[0];let w=numeric(p.widthCm),h=numeric(p.heightCm),l=numeric(p.lengthCm);
   // Only confirmed 20×30 envelope identity; depth is an editable estimate, not a measured dimension.
   if(p.kind==='envelope'&&p.productId===OPE_ENVELOPE_ID&&p.variantId===null&&(!positive(w)||!positive(l)||!positive(h))){
     if(!positive(policy.envelopeDepthCm))return unknown();
     w=20;l=30;h=policy.envelopeDepthCm!;estimatedEnvelope=true;
   }
   if(!positive(w)||!positive(h)||!positive(l))return unknown();
   liters+=line.quantity*w*h*l/1000;count+=line.quantity;
 }
 if(volumeCount!=null&&(!Number.isSafeInteger(volumeCount)||volumeCount!==count))return unknown();
 return {liters:Math.round(liters*1000000)/1000000,source:estimatedEnvelope?'envelope_estimate':source};
}
export type FamilyProfile={productId:string;unit:string;physical:number;liters:number;variantId?:string|null;wholePresentation?:true;exclusiveUpperPhysical?:number};
export type PhysicalLoad={productId:string;unit:string|null;quantity:number;variantId?:string|null;catalogUnit?:string|null;incompatiblePresentation?:boolean};
type LoosePresentation={product_id:string;variant_id:string|null;commercial_unit_label:string;conversion_factor:number;composition_mode:string;is_active:boolean};
/** Extend only verified loose-unit profiles of the existing B3 matrix.
 * The whole original sack boundary comes from its active presentation; never
 * translate closed stock into loose grams or a sealed biscuit box into units.
 * Package dimensions and factor are read from the existing catalog.
 */
export function scopedLooseDispatchProfile(family:string|null,cp:LoosePresentation,unit:string|null,liters:number,originalSackBoundary:number|null=null):FamilyProfile|null {
 const physical=Number(cp.conversion_factor);
 if(!cp.is_active||cp.composition_mode!=='single'||!cp.product_id||!Number.isSafeInteger(physical)||physical<=0||!positive(liters))return null;
 const base={productId:cp.product_id,variantId:cp.variant_id,physical,liters,wholePresentation:true as const};
 if(family==='B01'&&cp.variant_id&&cp.commercial_unit_label==='pacote'&&unit==='un')return {...base,unit};
 if(family==='G11'&&cp.variant_id===null&&cp.commercial_unit_label==='kg'&&unit==='g'&&originalSackBoundary!==null&&originalSackBoundary>physical&&Number.isSafeInteger(originalSackBoundary))return {...base,unit,exclusiveUpperPhysical:originalSackBoundary};
 return null;
}
// Rateio only: interpolate occupied-space proxy within the SAME physical
// product/unit, using its validated shipping profiles. Scoped loose profiles
// also require the exact variant and complete physical pack multiples. This
// is not a prediction of the actual number of shipping boxes.
export function estimateFamilyCubage(items:readonly PhysicalLoad[],profiles:readonly FamilyProfile[]):Cubage{
 if(!items.length)return unknown();
 const groups=new Map<string,{productId:string;unit:string;variantId?:string|null;scoped:boolean;quantity:number}>();
 for(const i of items){
  if(!i.productId||!['un','g'].includes(i.unit??'')||!positive(i.quantity))return unknown();
  const scoped=profiles.some(p=>p.productId===i.productId&&p.unit===i.unit&&p.variantId!==undefined);
  if(scoped&&(i.variantId===undefined||i.catalogUnit!==i.unit||i.incompatiblePresentation))return unknown();
  const key=JSON.stringify([i.productId,i.unit,scoped?i.variantId:'family']);
  const current=groups.get(key)??{productId:i.productId,unit:i.unit!,variantId:i.variantId,scoped,quantity:0};
  current.quantity+=i.quantity;groups.set(key,current);
 }
 let liters=0;
 for(const g of groups.values()){
  const matches=profiles.filter(p=>p.productId===g.productId&&p.unit===g.unit&&positive(p.physical)&&positive(p.liters)&&
    (g.scoped?p.variantId!==undefined&&p.variantId===g.variantId:p.variantId===undefined)&&
    (!p.wholePresentation||Number.isSafeInteger(g.quantity/p.physical))&&
    (p.exclusiveUpperPhysical===undefined||g.quantity<p.exclusiveUpperPhysical));
  if(!matches.length)return unknown();
  if(g.scoped&&matches.some(p=>matches.some(q=>q.physical===p.physical&&q.liters!==p.liters)))return unknown();
  // Nearest validated presentation on ratio scale; ties prefer larger profile.
  const chosen=[...matches].sort((a,b)=>Math.abs(Math.log(a.physical/g.quantity))-Math.abs(Math.log(b.physical/g.quantity))||b.physical-a.physical)[0];
  liters+=chosen.liters*g.quantity/chosen.physical;
 }
 return positive(liters)?{liters:Math.round(liters*1000000)/1000000,source:'family_estimate'}:unknown();
}

/** Owner-confirmed dispatch proxy patterns, read from a versioned rule rather
 * than hard-coded product names or orders. These are B4-only space estimates:
 * they never establish B3 consumption, commercial composition or a stock exit.
 * A single pattern can consume an exact multi-product physical fingerprint. */
export type DispatchPhysicalPart={productId:string;variantIds:(string|null)[];unit:'un'|'g';quantity:number};
export type DispatchPhysicalRule={parts:DispatchPhysicalPart[];packageProfileCode?:string;packages?:PackageLine[];estimatedDimensions?:{widthCm:number;heightCm:number;lengthCm:number;sourceUrl:string}};
export function parseDispatchPhysicalRules(raw:unknown):DispatchPhysicalRule[] {
 if(!raw||typeof raw!=='object'||!Array.isArray((raw as {rules?:unknown}).rules))return [];
 const rules=(raw as {rules:unknown[]}).rules;
 const uuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
 const valid=rules.every((rule:any)=>rule&&Array.isArray(rule.parts)&&rule.parts.length>0
  &&new Set(rule.parts.map((p:any)=>p?.productId)).size===rule.parts.length
  &&rule.parts.every((p:any)=>p&&uuid(p.productId)&&['un','g'].includes(p.unit)&&Number.isSafeInteger(p.quantity)&&p.quantity>0
    &&Array.isArray(p.variantIds)&&p.variantIds.length>0&&p.variantIds.every((v:unknown)=>v===null||uuid(v))
    &&new Set(p.variantIds).size===p.variantIds.length)
  &&((typeof rule.packageProfileCode==='string'&&rule.packageProfileCode.startsWith('B3-')&&rule.packages===undefined)
    ||(rule.packageProfileCode===undefined&&Array.isArray(rule.packages)&&rule.packages.length>0
      &&rule.packages.every((p:any)=>p&&uuid(p.productId)&&(p.variantId===null||uuid(p.variantId))&&Number.isSafeInteger(p.quantity)&&p.quantity>0)))
  &&(rule.estimatedDimensions===undefined||(rule.packages?.length===1&&rule.packages[0].quantity===1&&rule.parts.length===1&&rule.parts[0].quantity===1&&rule.parts[0].unit==='un'&&rule.parts[0].variantIds.length===1&&rule.parts[0].productId===rule.packages[0].productId&&rule.parts[0].variantIds[0]===rule.packages[0].variantId&&rule.estimatedDimensions&&positive(rule.estimatedDimensions.widthCm)&&positive(rule.estimatedDimensions.heightCm)&&positive(rule.estimatedDimensions.lengthCm)&&typeof rule.estimatedDimensions.sourceUrl==='string'&&rule.estimatedDimensions.sourceUrl.startsWith('https://'))));
 return valid?rules as DispatchPhysicalRule[]:[];
}
/** Explicit analogue dimensions are consulted only when the original sealed
 * variant exists with all three dimensions absent. A partially filled or
 * invalid actual measurement remains pending; don't mix real and proxy values. */
export function cubageForPhysicalRule(rule:DispatchPhysicalRule,catalog:readonly PackageDimension[],policy:DispatchPolicy):Cubage{
 if(!rule.packages)return unknown();
 const exact=cubageFromPackages(rule.packages,catalog,policy,'matrix_estimate');
 if(exact.liters!==null||!rule.estimatedDimensions||rule.packages.length!==1)return exact;
 const p=rule.packages[0];
 const dims=catalog.filter(d=>d.productId===p.productId&&d.variantId===p.variantId);
 if(dims.length!==1||[dims[0].widthCm,dims[0].heightCm,dims[0].lengthCm].some(v=>v!==null&&v!==undefined&&v!==''))return exact;
 const proxy=cubageFromPackages(rule.packages,[{...dims[0],...rule.estimatedDimensions}],policy,'matrix_estimate');
 return proxy.liters===null?proxy:{...proxy,source:'policy_estimate'};
}

/** Exact quantities and catalog units required. Unknown, overlapping or partial
 * patterns never substitute a package or claim actual consolidated volumes. */
export function estimatePhysicalRuleCubage(items:readonly PhysicalLoad[],rules:readonly DispatchPhysicalRule[],
 resolvePackages:(rule:DispatchPhysicalRule)=>Cubage,profiles:readonly FamilyProfile[]):Cubage|null {
 const candidates=rules.flatMap(rule=>{
  const indices:number[]=[];
  for(const part of rule.parts){
   const matching=items.map((i,index)=>({i,index})).filter(({i})=>i.productId===part.productId);
   if(!matching.length||matching.some(({i})=>i.catalogUnit!==part.unit||i.unit!==part.unit||i.incompatiblePresentation
      ||i.variantId===undefined||!part.variantIds.includes(i.variantId)||!positive(i.quantity))
      ||matching.reduce((sum,{i})=>sum+i.quantity,0)!==part.quantity)return [];
   indices.push(...matching.map(x=>x.index));
  }
  return [{rule,indices}];
 });
 if(!candidates.length)return null;
 const used=new Set<number>();
 let liters=0,configuredEstimate=false;
 for(const c of candidates){
  if(c.indices.some(i=>used.has(i)))return unknown();
  const v=resolvePackages(c.rule);
  if(!positive(v.liters))return unknown();
  liters+=v.liters!;
  configuredEstimate ||= v.source==='policy_estimate';
  c.indices.forEach(i=>used.add(i));
 }
 const rest=items.filter((_,i)=>!used.has(i));
 if(rest.length){
  const v=estimateFamilyCubage(rest,profiles);
  if(!positive(v.liters))return unknown();
  liters+=v.liters!;
 }
 return positive(liters)?{liters:Math.round(liters*1000000)/1000000,source:configuredEstimate?'policy_estimate':'family_estimate'}:unknown();
}

export function withPolicyCubage(c:Cubage,p:DispatchPolicy):Cubage{
 return positive(c.liters)?c:positive(p.fallbackOrderLiters)?{liters:p.fallbackOrderLiters,source:'policy_estimate'}:unknown();
}
function splitCents(total:number,weights:readonly {id:string;weight:number}[]):Map<string,number>{
 const denominator=weights.reduce((s,w)=>s+w.weight,0);
 if(!Number.isSafeInteger(total)||total<0||!positive(denominator)||weights.some(w=>!positive(w.weight)))return new Map();
 const portions=weights.map(w=>{const raw=total*w.weight/denominator;const floor=Math.floor(raw);return {id:w.id,cents:floor,remainder:raw-floor};});
 let residual=total-portions.reduce((s,w)=>s+w.cents,0);
 portions.sort((a,b)=>b.remainder-a.remainder||a.id.localeCompare(b.id));
 if(residual<0||residual>portions.length)throw Error('Distribuição monetária inconsistente');
 for(let i=0;i<residual;i++)portions[i].cents++;
 return new Map(portions.map(w=>[w.id,w.cents]));
}
export function allocateHybridPool(totalCents:number,orders:readonly HybridOrder[],policy:DispatchPolicy){
 if(!validateDispatchPolicy(policy)||!Number.isSafeInteger(totalCents)||totalCents<0||new Set(orders.map(o=>o.id)).size!==orders.length)throw Error('Pool de rateio inválido.');
 const eligible=orders.filter(o=>o.eligibility==='eligible');
 const unresolved=orders.filter(o=>o.eligibility==='uncertain').length;
 const weights=eligible.map(o=>({id:o.id,cubage:withPolicyCubage(o.cubage,policy)}));
 const fixedCents=Math.round(totalCents*policy.fixedPct/100);
 // The fixed part is a provisional management reference among known eligible
 // orders. Uncertain eligibility/weight holds the variable part; no final claim.
 const fixed=totalCents>0?splitCents(fixedCents,eligible.map(o=>({id:o.id,weight:1}))):new Map<string,number>();
 const completeVolume=unresolved===0&&weights.length>0&&weights.every(w=>positive(w.cubage.liters));
 const variable=totalCents>0&&completeVolume?splitCents(totalCents-fixedCents,weights.map(w=>({id:w.id,weight:w.cubage.liters!}))):new Map<string,number>();
 const rows=eligible.map(o=>({id:o.id,reference:o.reference,channel:o.channel,account:o.account,cubage:weights.find(w=>w.id===o.id)!.cubage,
   fixedCents:fixed.get(o.id)??null,variableCents:variable.get(o.id)??null,
   amountCents:fixed.has(o.id)||variable.has(o.id)?(fixed.get(o.id)??0)+(variable.get(o.id)??0):null}));
 const allocated=rows.reduce((s,r)=>s+(r.amountCents??0),0);
 return {totalCents,allocatedCents:allocated,pendingCents:totalCents-allocated,rows,eligible:eligible.length,uncertain:unresolved,
   measured:weights.filter(w=>w.cubage.source==='observed_packaging').length,
   estimated:weights.filter(w=>w.cubage.liters!==null&&w.cubage.source!=='observed_packaging').length,
   unknown:weights.filter(w=>w.cubage.liters===null).length};
}
export function buildHybridReport(movements:readonly HybridMovement[],monthlyOrders:readonly HybridOrder[],routeOrders:ReadonlyMap<string,readonly HybridOrder[]>,policy:DispatchPolicy){
 if(new Set(movements.map(m=>m.id)).size!==movements.length||movements.some(m=>!Number.isSafeInteger(m.cents)||m.cents<=0))throw Error('Movimentos inválidos ou repetidos.');
 const valid=movements.filter(m=>!m.directlyLinked);
 const associated=movements.filter(m=>m.directlyLinked).reduce((s,m)=>s+m.cents,0);
 const monthPool=valid.filter(m=>m.routeId===null);
 const routeGroups=[...new Set(valid.flatMap(m=>m.routeId?[m.routeId]:[]))].map(routeId=>({
   routeId,pool:allocateHybridPool(valid.filter(m=>m.routeId===routeId).reduce((s,m)=>s+m.cents,0),routeOrders.get(routeId)??[],policy),
 }));
 // Route costs and monthly unlinked expenses are disjoint financial sources.
 // All eligible monthly orders, including those with routes, share only the
 // genuinely shared residual expenses in the month.
 const month=allocateHybridPool(monthPool.reduce((s,m)=>s+m.cents,0),monthlyOrders,policy);
 const total=movements.reduce((s,m)=>s+m.cents,0);
 const allocated=month.allocatedCents+routeGroups.reduce((s,r)=>s+r.pool.allocatedCents,0);
 return {totalCents:total,explicitlyAssociatedCents:associated,allocatedCents:allocated,pendingCents:total-associated-allocated,month,routeGroups};
}
