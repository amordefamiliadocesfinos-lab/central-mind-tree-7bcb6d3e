type Row={id:string;order_id:string|null;prediction_snapshot_id:string;status:string;created_at:string;comparison_snapshot:any;observed_snapshot:any};
export function economicCoverage(rows:Row[]){
 const groups=new Map<string,Row[]>();const ids=new Set<string>();
 for(const r of rows){if(ids.has(r.id))throw Error('Reconciliação duplicada');ids.add(r.id);if(!r.order_id)continue;groups.set(r.order_id,[...(groups.get(r.order_id)||[]),r]);}
 return [...groups.entries()].map(([orderId,versions])=>{const sorted=[...versions].sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id));const row=sorted[0];const blocks=row.comparison_snapshot?.economic?.blocks??{};const known=['B1','B2','B3','B4','B5','B6','B7'].filter(k=>typeof blocks[k]?.observedAmount==='number'&&Number.isFinite(blocks[k].observedAmount));return {orderId,row,versions:versions.length,known,pending:['B1','B2','B3','B4','B5','B6','B7'].filter(k=>!known.includes(k)),observedSubtotal:known.length?known.reduce((s,k)=>s+blocks[k].observedAmount,0):null};});
}
