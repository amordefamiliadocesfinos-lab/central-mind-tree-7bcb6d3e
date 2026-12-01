type Row={id:string;order_id:string|null;prediction_snapshot_id:string;status:string;created_at:string;comparison_snapshot:any;observed_snapshot:any};
export function economicCoverage(rows:Row[]){
 const groups=new Map<string,Row[]>();const ids=new Set<string>();
 for(const r of rows){if(ids.has(r.id))throw Error('Reconciliação duplicada');ids.add(r.id);if(!r.order_id)continue;groups.set(r.order_id,[...(groups.get(r.order_id)||[]),r]);}
 return [...groups.entries()].map(([orderId,versions])=>{const sorted=[...versions].sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id));const row=sorted[0];const blocks=row.comparison_snapshot?.economic?.blocks??{};const known=['B1','B2','B3','B4','B5','B6','B7'].filter(k=>typeof blocks[k]?.observedAmount==='number'&&Number.isFinite(blocks[k].observedAmount));return {orderId,row,versions:versions.length,known,pending:['B1','B2','B3','B4','B5','B6','B7'].filter(k=>!known.includes(k)),observedSubtotal:known.length?known.reduce((s,k)=>s+blocks[k].observedAmount,0):null};});
}

export type EconomicReviewOrder={id:string;channel:string|null;status:string;deleted_at:string|null;total_value:number|null};
export type EconomicReviewPrediction={id:string;marketplace:string;channel_account_id:string|null;product_id:string|null;variant_id:string|null;commercial_presentation_id:string|null;created_at:string;effective_at:string;result_snapshot:any};
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
export function economicResultReview(orders:EconomicReviewOrder[],predictions:EconomicReviewPrediction[],reviews:Row[]){
 for(const source of [orders,predictions,reviews])if(source.some(r=>!r.id)||new Set(source.map(r=>r.id)).size!==source.length)throw Error('Identidade de fonte inválida ou duplicada.');
 const predictionIds=new Set(predictions.map(p=>p.id));
 const latest=economicCoverage(reviews),byOrder=new Map(latest.map(r=>[r.orderId,r]));
 const eligible=orders.filter(o=>!o.deleted_at&&o.status!=='cancelado');
 const groups=new Map<string,{channel:string;orders:number;withoutGross:number;withReview:number;withVisiblePrediction:number;withObservedBlocks:number}>();
 for(const o of eligible){
  const key=o.channel||'Sem canal informado',g=groups.get(key)||{channel:key,orders:0,withoutGross:0,withReview:0,withVisiblePrediction:0,withObservedBlocks:0};
  const review=byOrder.get(o.id);
  g.orders++;if(!finite(o.total_value))g.withoutGross++;
  if(review){g.withReview++;if(predictionIds.has(review.row.prediction_snapshot_id))g.withVisiblePrediction++;if(review.known.length)g.withObservedBlocks++;}
  groups.set(key,g);
 }
 const snapshots=predictions.map(p=>{
  const e=p.result_snapshot?.economic,c=e?.contribution,s=e?.structural;
  // The snapshot's scope is the original commercial simulation, not the sale.
  return {...p,contribution:c?.completeness==='COMPLETE'&&finite(c.amount)?c.amount:null,structural:s?.completeness==='COMPLETE'&&finite(s.amount)?s.amount:null,knownContribution:finite(c?.knownContribution)?c.knownContribution:null,completeness:typeof c?.completeness==='string'?c.completeness:'UNKNOWN'};
 });
 return {channels:[...groups.values()].sort((a,b)=>a.channel.localeCompare(b.channel)),orderCount:eligible.length,reviewCount:eligible.filter(o=>byOrder.has(o.id)).length,snapshots,orphanReviews:latest.filter(r=>!eligible.some(o=>o.id===r.orderId)).length};
}
export function reviewBlockDetails(row:Row){
 const blocks=row.comparison_snapshot?.economic?.blocks??{};
 return ['B1','B2','B3','B4','B5','B6','B7','B8','B9'].map(block=>{
  const b=blocks[block];
  return {block,predicted:finite(b?.predictedAmount)?b.predictedAmount:null,observed:finite(b?.observedAmount)?b.observedAmount:null,delta:b?.status==='validated'&&finite(b.predictedAmount)&&finite(b.observedAmount)&&finite(b.delta)?b.delta:null,status:b?.status==='validated'?'validated':b?.status==='partial'?'partial':'inconclusive'};
 });
}
