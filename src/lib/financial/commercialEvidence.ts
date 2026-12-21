export function logisticsEvidence(rows:{id:string;value:number;value_paid:number}[]){
 if(!rows.length)return null;
 if(new Set(rows.map(r=>r.id)).size!==rows.length||rows.some(r=>r.value==null||r.value_paid==null||!Number.isFinite(Number(r.value))||!Number.isFinite(Number(r.value_paid))||Number(r.value)<0||Number(r.value_paid)<0||Number(r.value_paid)>Number(r.value)))return null;
 return {cost:rows.reduce((s,r)=>s+Number(r.value),0),paid:rows.reduce((s,r)=>s+Number(r.value_paid),0),ids:rows.map(r=>r.id)};
}
export function attributedFee(link:any,settlement:any,count:number|null,account:string|null,multiple:boolean){
 if(multiple||!account||!link||!settlement||settlement.channel_account_id!==account||settlement.status!=='conciliado')return null;
 const valid=(v:any)=>v!=null&&Number.isFinite(Number(v))&&Number(v)>=0;
 if(!valid(link.gross_value)||!valid(link.net_value)||!valid(link.fee_value))return null;
 const gross=Number(link.gross_value),net=Number(link.net_value),fee=Number(link.fee_value);
 if(count===1&&valid(settlement.fee_value)&&valid(settlement.gross_value)&&valid(settlement.net_value)&&Math.abs(Number(settlement.gross_value)-Number(settlement.net_value)-Number(settlement.fee_value))<.005&&Math.abs(gross-Number(settlement.gross_value))<.005)return Number(settlement.fee_value);
 return fee>0&&Math.abs(gross-net-fee)<.005?fee:null;
}
export function attributedFinancialCost(rows:any[],logisticsIds:string[]){
 const selected=rows.filter(r=>r.block==='B6'&&['B6.1','B6.2','B6.3'].includes(r.subcategory));
 if(!selected.length)return null;
 if(selected.some(r=>!r.financial_entry||r.financial_entry.lifecycle_status!=='active'||logisticsIds.includes(r.financial_entry_id)||r.allocated_value==null||!Number.isFinite(Number(r.allocated_value))||Number(r.allocated_value)<0||Number(r.allocated_value)>Number(r.financial_entry.value)||!['COST','RECOVERY','BENEFIT'].includes(r.effect)||(r.effect==='COST'?r.financial_entry.type!=='pagar':r.financial_entry.type!=='receber')))return null;
 if(new Set(selected.map(r=>r.financial_entry_id)).size!==selected.length)return null;
 return {amount:selected.reduce((s,r)=>s+Number(r.allocated_value)*(r.effect==='COST'?1:-1),0),ids:selected.map(r=>r.id)};
}

export type SalesCostOrder={id:string;order_number:string|null;channel:string|null;status:string;deleted_at:string|null};
export type SalesFreight={id:string;order_id:string|null;value:number;value_paid:number;is_conciliated:boolean};
export type SalesCostLink={id:string;order_id:string|null};
// Counts source coverage, not completeness of order margin. No allocation inference.
export function salesCostCoverage(orders:SalesCostOrder[],freight:SalesFreight[],settlementLinks:SalesCostLink[],financialLinks:SalesCostLink[]){
 for(const rows of [orders,freight,settlementLinks,financialLinks])if(rows.some(r=>!r.id)||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('Identidade duplicada ou ausente.');
 const eligible=orders.filter(o=>!o.deleted_at&&o.status!=='cancelado');
 const rows=eligible.map(order=>{
  const entries=freight.filter(e=>e.order_id===order.id);
  return {order,freight:logisticsEvidence(entries),freightCount:entries.length,freightIds:entries.map(e=>e.id),unconfirmed:entries.filter(e=>!e.is_conciliated).length,settlementCount:settlementLinks.filter(e=>e.order_id===order.id).length,financialCount:financialLinks.filter(e=>e.order_id===order.id).length};
 });
 const groups=new Map<string,typeof rows>();
 for(const row of rows){const key=row.order.channel||'Sem canal informado';const group=groups.get(key)||[];group.push(row);groups.set(key,group);}
 return {rows,channels:[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([channel,group])=>({
  channel,orders:group.length,withFreight:group.filter(r=>r.freight!==null).length,invalidFreight:group.filter(r=>r.freightCount>0&&!r.freight).length,
  registeredFreight:group.some(r=>r.freight)?group.reduce((s,r)=>s+(r.freight?.cost??0),0):null,
  paidFreight:group.some(r=>r.freight)?group.reduce((s,r)=>s+(r.freight?.paid??0),0):null,
  withSettlement:group.filter(r=>r.settlementCount>0).length,withFinancial:group.filter(r=>r.financialCount>0).length
 })),excludedFreight:freight.filter(f=>!eligible.some(o=>o.id===f.order_id)).length};
}

// Evaluate explicitly registered financial allocations at their original grain.
// This is a conservative source review, not proof of actual cash or full cost.
type AttributionEntry={value:string|number;type:string;lifecycle_status:string;notes?:string|null};
export type CostAttribution={id:string;financial_entry_id:string;order_id:string|null;incident_id:string|null;block:string;subcategory:string;effect:string;allocated_value:string|number|null;financial_entry:AttributionEntry|null;incident?:{id:string;source_type:string|null;source_id:string|null}|null};
const sourceUnits=(v:unknown)=>{
 if(typeof v!=='number'&&typeof v!=='string')return null;
 const s=String(v);
 if(!/^\d+(?:\.\d+)?$/.test(s))return null;
 const [w,f='']=s.split('.');
 return {units:BigInt(w+f),scale:f.length};
};
function b7AttributionIssue(r:CostAttribution):string|null {
 if(!r.incident_id||r.incident?.id!==r.incident_id)return 'Incidente não confirmado';
 if(!r.order_id)return 'Pedido não identificado';
 // The canonical Separation writer stores orders.id in source_id, not a separation or production ID.
 if(r.incident.source_type!=='order_separation'||!r.incident.source_id)return 'Origem do pedido da ocorrência não comprovada';
 if(r.incident.source_id!==r.order_id)return 'Ocorrência pertence a outro pedido';
 if(!/^B7\.[1-7]$/.test(r.subcategory))return 'Natureza da perda a revisar';
 return null;
}
export function reviewCostAttributions(rows:CostAttribution[],logisticsIds:string[]){
 const ids=new Set<string>();
 const byEntry=new Map<string,CostAttribution[]>();
 for(const r of rows){
  if(!r.id||ids.has(r.id))throw Error('Atribuição duplicada ou sem identidade.');
  ids.add(r.id);const g=byEntry.get(r.financial_entry_id)??[];g.push(r);byEntry.set(r.financial_entry_id,g);
 }
 const invalid=new Map<string,string>();
 for(const [id,g] of byEntry){
  const principal=sourceUnits(g[0].financial_entry?.value);
  const values=g.map(r=>sourceUnits(r.allocated_value));
  if(!id||!principal||values.some(v=>v===null)){invalid.set(id,'Valor ou obrigação de origem indisponível');continue;}
  const scale=Math.max(principal.scale,...values.map(v=>v!.scale));
  const units=(v:NonNullable<ReturnType<typeof sourceUnits>>)=>v.units*10n**BigInt(scale-v.scale);
  if(values.reduce((sum,v)=>sum+units(v!),0n)>units(principal)){invalid.set(id,'Atribuições excedem a obrigação');continue;}
  if(logisticsIds.includes(id)){invalid.set(id,'Origem logística B4: evitar dupla contagem');continue;}
  if(new Set(g.map(r=>r.block)).size>1){invalid.set(id,'Origem compartilhada entre blocos: revisar atribuição');continue;}
 }
 return rows.map(r=>{
  const entry=r.financial_entry;
  const value=sourceUnits(r.allocated_value);
  const reason=invalid.get(r.financial_entry_id)??(!entry||entry.lifecycle_status!=='active'?'Obrigação ausente ou inativa':!['COST','RECOVERY','BENEFIT'].includes(r.effect)||(r.effect==='COST'?entry.type!=='pagar':entry.type!=='receber')?'Efeito incompatível com a obrigação':r.block==='B6'?(!r.order_id?'Pedido não identificado':!['B6.1','B6.2','B6.3'].includes(r.subcategory)?'Tributo ou natureza fora do recorte financeiro':null):r.block==='B7'?b7AttributionIssue(r):'Bloco fora do recorte');
  return {row:r,eligible:!reason&&value!==null,reason:reason??(value===null?'Valor inválido':null)};
 });
}
// The complete set of allocations for each source is required, including other orders.
export function attributedOrderCost(rows:CostAttribution[],logisticsIds:string[],orderId:string,block:'B6'|'B7'){
 const reviewed=reviewCostAttributions(rows,logisticsIds).filter(x=>x.row.order_id===orderId&&x.row.block===block&&(block!=='B6'||['B6.1','B6.2','B6.3'].includes(x.row.subcategory)));
 if(!reviewed.length||reviewed.some(x=>!x.eligible))return null;
 const values=reviewed.map(x=>sourceUnits(x.row.allocated_value)!);
 const scale=Math.max(2,...values.map(v=>v.scale));
 const total=values.reduce((sum,v,i)=>sum+v.units*10n**BigInt(scale-v.scale)*(reviewed[i].row.effect==='COST'?1n:-1n),0n);
 const amount=Number(total)/10**scale;
 if(!Number.isFinite(amount))return null;
 return {amount,ids:reviewed.map(x=>x.row.id)};
}
