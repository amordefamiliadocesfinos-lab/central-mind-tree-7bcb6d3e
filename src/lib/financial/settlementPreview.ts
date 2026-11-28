// Consultive validation only; no financial writer.
export function settlementPreview(gross:number,fee:number,bankCredit:number){
 const cents=(n:number)=>Number.isFinite(n)&&n>=0&&Number.isSafeInteger(Math.round(n*100))&&Math.abs(n*100-Math.round(n*100))<0.000001?Math.round(n*100):null;
 const g=cents(gross),f=cents(fee),b=cents(bankCredit);
 if(g===null||f===null||b===null||g<=0||f>g)return null;
 return {gross:g/100,fee:f/100,net:(g-f)/100,bankCredit:b/100,difference:(b-g+f)/100,matches:b===g-f};
}
export function matchesSettlementAccount(entry:{channel_account_id?:string|null;order?:{channel_account_id?:string|null;channel?:string;deleted_at?:string|null}|null},id:string){
 return Boolean(id&&entry.order?.channel==='shopee'&&!entry.order.deleted_at&&entry.order.channel_account_id===id&&(!entry.channel_account_id||entry.channel_account_id===id));
}
