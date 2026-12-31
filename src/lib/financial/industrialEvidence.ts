type AcquisitionReceipt = {id:string;status:string;confirmed_at:string|null;items?:{id:string;purchase_order_item_id:string;received_purchase_qty:number|string}[]|null};
export type MassVariant={id:string;product_id:string;unit:string|null;is_active:boolean;attributes:Record<string,unknown>|null};
export type Acquisition={id:string;product_id:string;variant_id:string|null;unit_price:number;conversion_factor:number;stock_unit_label:string;presentation_snapshot?:{is_approximate?:boolean;expense_only?:boolean}|null;ordered_purchase_qty?:number|string;order:{id?:string;status:string;billing_status:string;billed_at:string|null;conversion_receipts?:AcquisitionReceipt[]|null}|null};
export function acquisitionReference(rows:Acquisition[],component:string,variant:string|null,unit:string,cutoff:string){
 const at=Date.parse(cutoff);
 if(!Number.isFinite(at))return null;
 // Um fator declarado aproximado é estimativa, não referência direta da unidade.
 // Snapshots legados sem o marcador preservam o comportamento existente.
 const eligible=rows.filter(r=>r.presentation_snapshot?.expense_only!==true&&r.presentation_snapshot?.is_approximate!==true&&r.product_id===component&&r.variant_id===variant&&r.stock_unit_label===unit&&r.order?.status==='recebido'&&r.order.billing_status==='invoiced'&&r.order.billed_at&&Number.isFinite(Date.parse(r.order.billed_at))&&Date.parse(r.order.billed_at)<=at&&Number(r.unit_price)>0&&Number(r.conversion_factor)>0&&Number.isFinite(Number(r.unit_price)/Number(r.conversion_factor)));
 eligible.sort((a,b)=>Date.parse(b.order!.billed_at!)-Date.parse(a.order!.billed_at!)||a.id.localeCompare(b.id));
 if(!eligible.length)return null;
 const first=eligible[0];const cost=Number(first.unit_price)/Number(first.conversion_factor);
 if(eligible.some(r=>Date.parse(r.order!.billed_at!)===Date.parse(first.order!.billed_at!)&&Number(r.unit_price)/Number(r.conversion_factor)!==cost))return null;
 return {cost,sourceId:first.id};
}
/**
 * Referência consultiva de gramas, não custo do lote consumido.
 * Usa somente a ligação física explícita de embalagem de venda/produção
 * com a única variante de gramas do mesmo produto. Não mistura famílias.
 * Na compra mais recente, pondera pelas quantidades efetivamente recebidas.
 * O cadastro atual não comprova o conteúdo histórico do lote aberto.
 */
export function massPackReference(rows:Acquisition[],variants:MassVariant[],component:string,variant:string|null,unit:string,cutoff:string){
 const at=Date.parse(cutoff);
 if(!variant||unit!=='g'||!Number.isFinite(at))return null;
 const own=variants.filter(v=>v.product_id===component&&v.is_active);
 if(new Set(own.map(v=>v.id)).size!==own.length)return null;
 const targets=own.filter(v=>v.unit==='g'&&v.attributes?.controle==='gramas'&&v.attributes?.uso==='producao');
 if(targets.length!==1||targets[0].id!==variant)return null;
 const packs=own.filter(v=>v.unit==='un'&&v.attributes?.uso==='venda_producao'&&typeof v.attributes?.conteudo_g==='number'&&Number.isFinite(v.attributes.conteudo_g)&&v.attributes.conteudo_g>0);
 const factors=new Map(packs.map(v=>[v.id,v.attributes!.conteudo_g as number]));
 const candidates=rows.filter(r=>r.presentation_snapshot?.expense_only!==true&&r.product_id===component&&r.variant_id&&factors.has(r.variant_id)&&r.stock_unit_label==='un'&&r.order?.status==='recebido'&&r.order.billing_status==='invoiced'&&r.order.billed_at&&Date.parse(r.order.billed_at)<=at);
 if(!candidates.length)return null;
 const latest=Math.max(...candidates.map(r=>Date.parse(r.order!.billed_at!)));
 const selected=candidates.filter(r=>Date.parse(r.order!.billed_at!)===latest).sort((a,b)=>a.id.localeCompare(b.id));
 if(!selected[0].order?.id||selected.some(r=>r.order?.id!==selected[0].order!.id)||new Set(selected.map(r=>r.id)).size!==selected.length)return null;
 let grams=0,amount=0;
 for(const r of selected){
  const qty=Number(r.ordered_purchase_qty),price=Number(r.unit_price),factor=Number(r.conversion_factor);
  // O fator da apresentação comprada é a quantidade de embalagens fechadas.
  if(r.presentation_snapshot?.is_approximate!==false||![qty,price,factor].every(n=>Number.isFinite(n)&&n>0)||!Number.isInteger(factor)||!Array.isArray(r.order?.conversion_receipts))return null;
  const receipts=r.order.conversion_receipts.filter(x=>x.status==='confirmed'&&x.confirmed_at&&Date.parse(x.confirmed_at)<=at);
  if(new Set(receipts.map(x=>x.id)).size!==receipts.length||receipts.some(x=>!Array.isArray(x.items)))return null;
  const items=receipts.flatMap(x=>x.items??[]).filter(i=>i.purchase_order_item_id===r.id);
  if(new Set(items.map(i=>i.id)).size!==items.length||items.some(i=>i.received_purchase_qty==null||!Number.isFinite(Number(i.received_purchase_qty))||Number(i.received_purchase_qty)<0))return null;
  const received=items.reduce((n,i)=>n+Number(i.received_purchase_qty),0);
  if(received!==qty)return null;
  grams+=received*factor*factors.get(r.variant_id!)!;
  amount+=received*price;
 }
 const cost=amount/grams;
 return Number.isFinite(cost)&&cost>0?{cost,sourceId:selected[0].id,sourceIds:selected.map(r=>r.id),orderId:selected[0].order!.id!,billedAt:new Date(latest).toISOString(),grams,amount}:null;
}
export function productionEvidence(fact:{quantity:number;status:string},consumptions:{id:string;quantity_consumed:number;quantity_applied:number|null;adjustment_status:string}[],processes:{id:string;total_value:number}[]){
 if(fact.status!=='confirmed'||!Number.isFinite(Number(fact.quantity))||Number(fact.quantity)<=0)return null;
 const unique=(rows:{id:string}[])=>new Set(rows.map(r=>r.id)).size===rows.length;
 if(!unique(consumptions)||!unique(processes))throw Error('Fonte duplicada.');
 const labor=processes.length&&processes.every(r=>r.total_value!=null&&Number.isFinite(Number(r.total_value))&&Number(r.total_value)>=0)?processes.reduce((s,r)=>s+Number(r.total_value),0):null;
 return {labor,laborPerUnit:labor===null?null:labor/Number(fact.quantity),pending:consumptions.filter(r=>r.adjustment_status!=='applied'||r.quantity_applied==null).length,consumptions:consumptions.length};
}

export type StockEvidenceRow={id:string;product_id:string;variant_id:string|null;quantity:number|string;location:string|null;product:{name:string;unit:string|null;is_active:boolean;is_manufactured:boolean;deleted_at:string|null}|null;variant:{product_id:string;variant_name:string;unit:string|null;is_active:boolean}|null};
export type ProductionReference={id:string;product_id:string;variant_id:string|null;quantity:number|string;status:string;occurred_at:string};
// References are coverage evidence, never a valuation of remaining stock or a realized B1 cost.
export function stockCostEvidence(stock:StockEvidenceRow[],purchases:Acquisition[],facts:ProductionReference[],cutoff:string){
 const unique=(rows:{id:string}[])=>rows.every(r=>r.id)&&new Set(rows.map(r=>r.id)).size===rows.length;
 if(!unique(stock)||!unique(purchases)||!unique(facts))throw Error('Fonte duplicada ou sem identidade.');
 const at=Date.parse(cutoff);
 if(!Number.isFinite(at))throw Error('Data de consulta inválida.');
 // Normalize time zones before using the existing acquisition reference rule.
 const normalized=purchases.map(p=>({...p,order:p.order&&{...p.order,billed_at:p.order.billed_at&&Number.isFinite(Date.parse(p.order.billed_at))?new Date(p.order.billed_at).toISOString():null}}));
 const eligibleFacts=facts.filter(f=>f.status==='confirmed'&&Number.isFinite(Number(f.quantity))&&Number(f.quantity)>0&&Number.isFinite(Date.parse(f.occurred_at))&&Date.parse(f.occurred_at)<=at);
 const rows=stock.map(row=>{
  if(row.quantity==null||!Number.isFinite(Number(row.quantity)))throw Error('Quantidade de estoque inválida.');
  const unit=row.variant_id?row.variant?.unit??row.product?.unit:row.product?.unit;
  const identityValid=Boolean(row.product&&(!row.variant_id||(row.variant&&row.variant.product_id===row.product_id)));
  const active=Boolean(identityValid&&row.product?.is_active&&!row.product.deleted_at&&(!row.variant_id||row.variant?.is_active));
  const acquisition=identityValid&&unit?acquisitionReference(normalized,row.product_id,row.variant_id,unit,new Date(at).toISOString()):null;
  const production=identityValid?eligibleFacts.filter(f=>f.product_id===row.product_id&&f.variant_id===row.variant_id):[];
  const coverage=!identityValid||!active||!unit?'identity_review':acquisition&&production.length?'both':acquisition?'purchase':production.length?'production':'missing';
  return {...row,unit,identityValid,active,acquisition,productionCount:production.length,coverage};
 }).filter(row=>Number(row.quantity)>0);
 const coverageCounts=(['identity_review','both','purchase','production','missing'] as const).map(key=>({key,count:rows.filter(r=>r.coverage===key).length}));
 return {rows,coverageCounts,positive:rows.length,withAcquisition:rows.filter(r=>r.acquisition!==null).length,withProduction:rows.filter(r=>r.productionCount>0).length,withoutReference:rows.filter(r=>!r.acquisition&&!r.productionCount).length,identityOrInactive:rows.filter(r=>!r.identityValid||!r.active).length,negative:stock.filter(r=>Number(r.quantity)<0).length};
}

export type ConsumptionCostLine={id:string;component_id:string;variant_id:string|null;quantity_consumed:number|string;quantity_applied:number|string|null;adjustment_status:string;unit_snapshot:string|null;component:{name:string;category:string|null;is_manufactured:boolean;is_intermediate:boolean}|null;variant:{product_id:string;variant_name:string}|null};
// Consultive reference at the date of manufacture. Never an attribution of purchase lot, COGS or realized margin.
export function consumptionCostEvidence(fact:{quantity:number|string;status:string;occurred_at:string},consumptions:ConsumptionCostLine[],purchases:Acquisition[],variants:MassVariant[]=[]){
 const cutoff=Date.parse(fact.occurred_at);
 if(fact.status!=='confirmed'||!Number.isFinite(Number(fact.quantity))||Number(fact.quantity)<=0||!Number.isFinite(cutoff))return null;
 if(new Set(consumptions.map(c=>c.id)).size!==consumptions.length||consumptions.some(c=>!c.id)||new Set(purchases.map(p=>p.id)).size!==purchases.length)throw Error('Fonte duplicada ou inválida.');
 const normalized=purchases.map(p=>({...p,order:p.order&&{...p.order,billed_at:p.order.billed_at&&Number.isFinite(Date.parse(p.order.billed_at))?new Date(p.order.billed_at).toISOString():null}}));
 const lines=consumptions.map(c=>{
  const category=c.component?.category;
  const kind=c.component?.is_manufactured||c.component?.is_intermediate?'intermediate':category==='Embalagens'?'packaging':category==='MATÉRIA PRIMA'||category==='Insumos'?'material':'other';
  const validIdentity=!!c.component&&(!c.variant_id||c.variant?.product_id===c.component_id)&&!!c.unit_snapshot;
  const applied=Number(c.quantity_applied),expected=Number(c.quantity_consumed);
  const validApplied=c.adjustment_status==='applied'&&c.quantity_applied!==null&&c.quantity_consumed!=null&&Number.isFinite(applied)&&Number.isFinite(expected)&&applied>0&&applied===expected;
  const direct=validIdentity&&validApplied&&(kind==='material'||kind==='packaging')?acquisitionReference(normalized,c.component_id,c.variant_id,c.unit_snapshot!,new Date(cutoff).toISOString()):null;
  const converted=validIdentity&&validApplied&&kind==='material'?massPackReference(normalized,variants,c.component_id,c.variant_id,c.unit_snapshot!,new Date(cutoff).toISOString()):null;
  const massReference=converted&&(!direct||Date.parse(converted.billedAt)>Date.parse(normalized.find(p=>p.id===direct.sourceId)?.order?.billed_at??''))?converted:null;
  const reference=massReference??direct;
  const rawEstimate=reference?applied*reference.cost:null;
  const estimate=rawEstimate!==null&&Number.isFinite(rawEstimate)?rawEstimate:null;
  const reason=!validIdentity?'identity':!validApplied?'pending_or_inconsistent':kind==='intermediate'?'internal_cost_pending':kind==='other'?'classification_pending':estimate===null?'purchase_reference_missing':null;
  return {...c,kind,validApplied,reference,massReference,estimate,reason};
 });
 const summarize=(kind:'material'|'packaging')=>{
  const group=lines.filter(l=>l.kind===kind),known=group.filter(l=>l.estimate!==null);
  const sum=known.reduce((s,l)=>s+l.estimate!,0);
  return {lines:group.length,covered:known.length,referenceAmount:known.length&&Number.isFinite(sum)?sum:null};
 };
 return {lines,material:summarize('material'),packaging:summarize('packaging'),pending:lines.filter(l=>!l.validApplied).length,unvalued:lines.filter(l=>l.estimate===null).length};
}

/** Group open cost evidence gaps by exact component/variant/unit/reason.
 * Counts only; incompatible physical units and different production lots are never summed. */
export function industrialCostGaps(facts:{id:string;costs:ReturnType<typeof consumptionCostEvidence>}[]){
 if(facts.some(f=>!f.id)||new Set(facts.map(f=>f.id)).size!==facts.length)throw Error('Fato duplicado ou inválido.');
 const groups=new Map<string,{key:string;componentId:string;variantId:string|null;name:string;variantName:string|null;unit:string|null;reason:string;lines:number;factIds:Set<string>}>();
 for(const f of facts)for(const c of f.costs?.lines??[]){
  if(c.estimate!==null)continue;
  const reason=c.reason??'purchase_reference_missing';
  const key=JSON.stringify([c.component_id,c.variant_id,c.unit_snapshot,reason]);
  const g=groups.get(key)??{key,componentId:c.component_id,variantId:c.variant_id,name:c.component?.name??'Componente não identificado',variantName:c.variant?.variant_name??null,unit:c.unit_snapshot,reason,lines:0,factIds:new Set<string>()};
  g.lines++;g.factIds.add(f.id);groups.set(key,g);
 }
 return [...groups.values()].map(g=>({...g,factIds:[...g.factIds].sort(),factCount:g.factIds.size})).sort((a,b)=>b.lines-a.lines||a.key.localeCompare(b.key));
}

/** Prior production is only a source candidate: current catalog unit is not a
 * historical unit snapshot, and matching a fact never proves lot consumption. */
export type IntermediateFactSource=ProductionReference & {product:{unit:string|null}|null;variant:{product_id:string;unit:string|null}|null};
export function intermediateProductionCandidates(fact:IntermediateFactSource,line:ConsumptionCostLine,facts:IntermediateFactSource[]){
 const cutoff=Date.parse(fact.occurred_at);
 if(!Number.isFinite(cutoff)||fact.status!=='confirmed'||!line.component||(!line.component.is_manufactured&&!line.component.is_intermediate)||!line.unit_snapshot||(line.variant_id&&line.variant?.product_id!==line.component_id))return {state:'identity_review' as const,ids:[] as string[]};
 const matching=facts.filter(f=>f.id!==fact.id&&f.status==='confirmed'&&Number.isFinite(Number(f.quantity))&&Number(f.quantity)>0&&f.product_id===line.component_id&&f.variant_id===line.variant_id&&Number.isFinite(Date.parse(f.occurred_at))&&Date.parse(f.occurred_at)<cutoff);
 const compatible=matching.filter(f=>f.product&&(f.variant_id?f.variant?.product_id===f.product_id&&f.variant.unit===line.unit_snapshot:f.product.unit===line.unit_snapshot));
 if(new Set(matching.map(f=>f.id)).size!==matching.length)throw Error('Fato de produção duplicado.');
 return {state:compatible.length?'prior_candidate' as const:matching.length?'unit_review' as const:'no_prior_fact' as const,ids:compatible.map(f=>f.id).sort()};
}

/** B1 reference of the ingredients of one real intermediate batch per measured gram.
 * Never a purchased-lot cost, labor, overhead or attributed cost of a downstream order. */
export type IntermediateBatchEvidence = IntermediateFactSource & {
 batch_recipe_id?:string|null;output_unit_snapshot?:string|null;material_selection_snapshot?:unknown;
 costs:ReturnType<typeof consumptionCostEvidence>;
};
export function batchUsesEstimatedVolumeConversion(batch:Pick<IntermediateBatchEvidence,'material_selection_snapshot'>){
 const snapshot=batch.material_selection_snapshot;
 return Array.isArray(snapshot)&&snapshot.some(row=>row?.unit_conversion?.status==='estimated');
}
export function batchMaterialReference(batch:IntermediateBatchEvidence){
 if(batch.status!=='confirmed'||!batch.batch_recipe_id||batch.output_unit_snapshot!=='g'
  ||!Number.isFinite(Number(batch.quantity))||Number(batch.quantity)<=0)return null;
 const costs=batch.costs;
 if(!costs?.lines.length||costs.pending||costs.unvalued||costs.lines.some(l=>l.kind!=='material'||!l.validApplied))return null;
 const amount=costs.material.referenceAmount;
 if(amount===null||!Number.isFinite(amount)||amount<=0)return null;
 return {factId:batch.id,recipeId:batch.batch_recipe_id,outputGrams:Number(batch.quantity),ingredientReferenceAmount:amount,referencePerGram:amount/Number(batch.quantity),estimatedQuantity:batchUsesEstimatedVolumeConversion(batch)};
}
/** Consultative reference from latest prior documented batch; no physical lot allocation.
 * A newer incomplete batch must not silently fall back to an older complete one. */
export function downstreamIntermediateReference(fact:IntermediateFactSource,line:ConsumptionCostLine,batches:IntermediateBatchEvidence[]){
 const consumed=Number(line.quantity_applied);
 if(fact.status!=='confirmed'||!line.component?.is_intermediate||line.unit_snapshot!=='g'||line.adjustment_status!=='applied'
  ||line.quantity_applied===null||!Number.isFinite(consumed)||consumed<=0||consumed!==Number(line.quantity_consumed)
  ||(line.variant_id&&line.variant?.product_id!==line.component_id))return null;
 const cutoff=Date.parse(fact.occurred_at);
 if(!Number.isFinite(cutoff))return null;
 const candidates=batches.filter(b=>b.id!==fact.id&&b.status==='confirmed'&&b.product_id===line.component_id&&b.variant_id===line.variant_id
  &&!!b.batch_recipe_id&&b.output_unit_snapshot==='g'&&Date.parse(b.occurred_at)<cutoff);
 candidates.sort((a,b)=>Date.parse(b.occurred_at)-Date.parse(a.occurred_at)||a.id.localeCompare(b.id));
 if(!candidates.length||new Set(candidates.map(b=>b.id)).size!==candidates.length||candidates.length>1&&Date.parse(candidates[0].occurred_at)===Date.parse(candidates[1].occurred_at))return null;
 const source=batchMaterialReference(candidates[0]);
 if(!source)return null;
 const amount=source.referencePerGram*consumed;
 return Number.isFinite(amount)?{...source,consumedGrams:consumed,referenceAmount:amount,occurredAt:candidates[0].occurred_at}:null;
}

