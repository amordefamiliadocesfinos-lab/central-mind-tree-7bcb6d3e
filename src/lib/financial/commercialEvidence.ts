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
