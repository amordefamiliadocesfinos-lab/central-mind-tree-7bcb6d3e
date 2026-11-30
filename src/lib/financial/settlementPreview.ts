import {moneyCents,remainingCents} from './manualMoney.ts';
// Consultive validation only; no financial writer.
export function settlementPreview(gross:number|string,fee:number|string,bankCredit:number|string){
 const g=moneyCents(gross),f=moneyCents(fee),b=moneyCents(bankCredit);
 if(g===null||f===null||b===null||g<=0||f>g)return null;
 return {gross:g/100,fee:f/100,net:(g-f)/100,bankCredit:b/100,difference:(b-g+f)/100,matches:b===g-f};
}
export function matchesSettlementAccount(entry:{channel_account_id?:string|null;order?:{channel_account_id?:string|null;channel?:string;deleted_at?:string|null}|null},id:string){
 return Boolean(id&&entry.order?.channel==='shopee'&&!entry.order.deleted_at&&entry.order.channel_account_id===id&&(!entry.channel_account_id||entry.channel_account_id===id));
}

export function selectedLegacyBalance(entries:{id:string;value:number|string;value_paid:number|string}[]){
 const seen=new Set<string>();let sum=0n;
 for(const e of entries){const remaining=remainingCents(e.value,e.value_paid);if(!e.id||seen.has(e.id)||remaining===null||remaining===0)return null;seen.add(e.id);sum+=BigInt(remaining);}
 return sum<=BigInt(Number.MAX_SAFE_INTEGER)?Number(sum):null;
}
export function receiptMovementMatches<T extends {id:string;value:number|string;movement_date:string}>(movements:T[],date:string,amount:number|string){
 const cents=moneyCents(amount);if(cents===null||cents===0)return [];
 return movements.filter(m=>m.movement_date===date&&moneyCents(m.value)===cents);
}

export type ReceiptEvidence={id:string;value:number|string;movement_date:string;account_id:string|null;entry?:{channel_account_id?:string|null}|null};
// Explicit selection only, never search subsets or infer a store from date/amount.
export function compareReceiptGroup(rows:ReceiptEvidence[],date:string,accountId:string,shopId:string,credit:number|string){
 const target=moneyCents(credit);
 if(!accountId||!shopId||!date||target===null||target===0||!rows.length)return null;
 const ids=new Set<string>();let total=0n,unknown=0,other=0;
 for(const r of rows){
  const amount=moneyCents(r.value);
  if(!r.id||ids.has(r.id)||r.account_id!==accountId||r.movement_date!==date||amount===null||amount===0)return null;
  ids.add(r.id);total+=BigInt(amount);
  if(!r.entry?.channel_account_id)unknown++;
  else if(r.entry.channel_account_id!==shopId)other++;
 }
 if(total>BigInt(Number.MAX_SAFE_INTEGER))return null;
 const difference=total-BigInt(target);
 return {total:Number(total)/100,credit:target/100,difference:Number(difference)/100,matches:difference===0n,unknown,other,allKnownSameShop:unknown===0&&other===0};
}
