type Row={id:string;order_id:string|null;prediction_snapshot_id:string;status:string;created_at:string;comparison_snapshot:any;observed_snapshot:any};
export function economicCoverage(rows:Row[]){
 const groups=new Map<string,Row[]>();const ids=new Set<string>();
 for(const r of rows){if(ids.has(r.id))throw Error('Reconciliação duplicada');ids.add(r.id);if(!r.order_id)continue;groups.set(r.order_id,[...(groups.get(r.order_id)||[]),r]);}
 return [...groups.entries()].map(([orderId,versions])=>{const sorted=[...versions].sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id));const row=sorted[0];const blocks=row.comparison_snapshot?.economic?.blocks??{};const known=['B1','B2','B3','B4','B5','B6','B7'].filter(k=>typeof blocks[k]?.observedAmount==='number'&&Number.isFinite(blocks[k].observedAmount));return {orderId,row,versions:versions.length,known,pending:['B1','B2','B3','B4','B5','B6','B7'].filter(k=>!known.includes(k)),observedSubtotal:known.length?known.reduce((s,k)=>s+blocks[k].observedAmount,0):null};});
}

export type EconomicOrderSource={id:string;order_number:string|null;channel:string|null;status:string;deleted_at:string|null;total_value:number|string|null};
export type PredictionSource={id:string;product_id:string|null;variant_id:string|null;marketplace:string;channel_account_id:string|null;effective_at:string;result_snapshot:any};
const DIRECT=['B1','B2','B3','B4','B5','B6','B7'];
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const recorded=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:typeof v==='string'&&/^\d+(\.\d+)?$/.test(v)&&Number.isFinite(Number(v))?Number(v):null;
// A coverage review, not a new economic composer. Snapshot grain, real revenue,
// cross-block attribution and structural allocation are not certified by presence.
export function economicDecisionCoverage(orders:EconomicOrderSource[],reviews:Row[],predictions:PredictionSource[]){
 for(const rows of [orders,reviews,predictions])if(rows.some(r=>!r.id)||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('Identidade econômica duplicada ou ausente.');
 const byOrder=new Map(economicCoverage(reviews).map(r=>[r.orderId,r]));
 const byPrediction=new Map(predictions.map(p=>[p.id,p]));
 const eligible=orders.filter(o=>!o.deleted_at&&o.status!=='cancelado');
 const rows=eligible.map(order=>{
  const review=byOrder.get(order.id);
  const prediction=review?byPrediction.get(review.row.prediction_snapshot_id):undefined;
  const blocks=review?.row.comparison_snapshot?.economic?.blocks??{};
  const comparison=DIRECT.map(block=>{
   const x=blocks[block];
   const observed=finite(x?.observedAmount)?x.observedAmount:null;
   const predicted=prediction&&finite(x?.predictedAmount)?x.predictedAmount:null;
   // Retain only explicit validated deltas consistent with the saved comparison.
   const delta=predicted!==null&&observed!==null&&x?.status==='validated'&&finite(x?.delta)&&Math.abs(x.delta-(observed-predicted))<0.0000011?x.delta:null;
   return {block,predicted,observed,delta,status:delta!==null?'validated':observed!==null?'partial':'missing'};
  });
  return {order,gross:recorded(order.total_value),review,prediction,comparison,observedCount:comparison.filter(x=>x.observed!==null).length,validatedCount:comparison.filter(x=>x.delta!==null).length,margin:null,profit:null};
 });
 const summarize=(group:typeof rows)=>({orders:group.length,withGross:group.filter(r=>r.gross!==null).length,recordedGross:group.some(r=>r.gross!==null)?group.reduce((s,r)=>s+(r.gross??0),0):null,reviewed:group.filter(r=>!!r.review).length,withPrediction:group.filter(r=>!!r.prediction).length,withObserved:group.filter(r=>r.observedCount>0).length,allDirectCompared:group.filter(r=>r.validatedCount===DIRECT.length).length});
 const channels=new Map<string,typeof rows>();
 for(const r of rows){const key=r.order.channel||'Sem canal informado';const group=channels.get(key)||[];group.push(r);channels.set(key,group);}
 const blockCoverage=DIRECT.map(block=>({block,missing:rows.filter(r=>r.comparison.find(x=>x.block===block)?.status==='missing').length,partial:rows.filter(r=>r.comparison.find(x=>x.block===block)?.status==='partial').length,validated:rows.filter(r=>r.comparison.find(x=>x.block===block)?.status==='validated').length}));
 return {rows,blockCoverage,total:summarize(rows),channels:[...channels].sort(([a],[b])=>a.localeCompare(b)).map(([channel,group])=>({channel,...summarize(group)})),predictions:predictions.length,excludedReviews:[...byOrder.keys()].filter(id=>!eligible.some(o=>o.id===id)).length};
}
