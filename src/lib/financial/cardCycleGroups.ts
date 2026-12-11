/** Presentation only: preserve signed balances and never net one cycle against another. */
export function partitionCardCycles<T extends {remaining:string;due_date:string}>(cycles:readonly T[]){
 const open:T[]=[],paid:T[]=[],review:T[]=[];
 for(const cycle of cycles){
  const remaining=Number(cycle.remaining);
  if(!cycle.remaining.trim()||!Number.isFinite(remaining)||remaining<0)review.push(cycle);
  else if(remaining>0)open.push(cycle);
  else paid.push(cycle);
 }
 const byDue=(a:T,b:T)=>a.due_date.localeCompare(b.due_date);
 return {open:open.sort(byDue),paid:paid.sort(byDue),review:review.sort(byDue)};
}
