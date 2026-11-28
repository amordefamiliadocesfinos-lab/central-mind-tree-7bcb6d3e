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
