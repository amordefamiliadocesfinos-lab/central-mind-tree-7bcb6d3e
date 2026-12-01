type Entry={id:string;value:number;value_paid:number;category:{name:string}|null;order_id:string|null;purchase_order_id:string|null;notes:string|null};
const names=new Set(['contador','manutenção e limpeza','software','utilidades','aluguel']);
export function structuralCandidates(rows:Entry[],excluded:Set<string>){
 const seen=new Set<string>();const groups=new Map<string,{name:string;due:number;paid:number;ids:string[]}>();
 for(const r of rows){if(seen.has(r.id))throw Error('Lançamento duplicado');seen.add(r.id);
 const name=r.category?.name?.trim();if(!name||!names.has(name.toLowerCase())||r.order_id||r.purchase_order_id||excluded.has(r.id)||r.notes?.includes('FIN-F17:order-logistics')||r.notes?.includes('FIN-E3:transfer:'))continue;
 if(r.value==null||r.value_paid==null||!Number.isFinite(Number(r.value))||!Number.isFinite(Number(r.value_paid))||Number(r.value)<0||Number(r.value_paid)<0)throw Error('Valor estrutural inválido');
 const g=groups.get(name)||{name,due:0,paid:0,ids:[]};g.due+=Number(r.value);g.paid+=Number(r.value_paid);g.ids.push(r.id);groups.set(name,g);
 }
 return [...groups.values()];
}
export function incidentEvidence(rows:{id:string;status:string;incident_type:string}[],attributions:{id:string;incident_id:string|null}[]){
 const ids=new Set<string>();const groups=new Map<string,{type:string;status:string;count:number}>();
 const attributed=new Set(attributions.map(a=>a.incident_id).filter(Boolean));
 for(const r of rows){if(ids.has(r.id))throw Error('Ocorrência duplicada');ids.add(r.id);const k=JSON.stringify([r.incident_type,r.status]);const g=groups.get(k)||{type:r.incident_type,status:r.status,count:0};g.count++;groups.set(k,g);}
 return {groups:[...groups.values()],withoutAttribution:rows.filter(r=>!attributed.has(r.id)).length,count:rows.length};
}

type IncidentSource={id:string;status:string;incident_type:string;area:string;title:string;source_type:string|null;source_id:string|null;source_item_id:string|null;unit:string|null;expected_quantity:number|string|null;applied_quantity:number|string|null;pending_quantity:number|string|null;created_at:string;product:{name:string}|null;variant:{variant_name:string}|null};
export type IncidentReviewRow=IncidentSource;
export function incidentReview(rows:IncidentSource[],attributions:{id:string;incident_id:string|null}[]){
 const summary=incidentEvidence(rows,attributions);
 if(attributions.some(a=>!a.id)||new Set(attributions.map(a=>a.id)).size!==attributions.length)throw Error('Atribuição duplicada ou inválida.');
 const counts=new Map<string,number>();
 for(const a of attributions)if(a.incident_id)counts.set(a.incident_id,(counts.get(a.incident_id)||0)+1);
 return {...summary,open:rows.filter(r=>r.status==='open').length,resolved:rows.filter(r=>r.status==='resolved').length,rows:rows.map(r=>({...r,attributionCount:counts.get(r.id)||0}))};
}
// Hypothetical revenue-denominator scenario, not an approved cost allocation.
export function structuralAbsorptionScenario(candidate:number,baseRevenue:number){
 if(!Number.isFinite(candidate)||candidate<0||!Number.isFinite(baseRevenue)||baseRevenue<=0)return null;
 const ratio=candidate/baseRevenue;
 return Number.isFinite(ratio)?{ratio,perHundred:ratio*100}:null;
}
