import {moneyCents} from './manualMoney.ts';
export type ManualShopeeReceipt={shopId:string;date:string;amount:string;accountId:string};
export type ReceiptIdentity={channel_account_id?:string|null;marketplace_account?:string|null};
export function manualReceiptInput(input:ManualShopeeReceipt){
 const cents=moneyCents(input.amount);
 if(!input.shopId||!input.accountId||!/^\d{4}-\d{2}-\d{2}$/.test(input.date)||!Number.isFinite(Date.parse(input.date+'T00:00:00Z'))||new Date(input.date+'T00:00:00Z').toISOString().slice(0,10)!==input.date||cents===null||cents<=0)throw Error('Selecione loja, conta financeira e data válidas; informe um valor positivo em centavos exatos.');
 return {...input,cents,value:cents/100};
}
// Same commercial shop/date/amount cannot be inserted twice through this flow,
// even if another financial account is selected. Distinct equal receipts require review.
export async function manualReceiptId(input:ManualShopeeReceipt){
 const v=manualReceiptInput(input);
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('fin-shopee-manual-v1|'+v.shopId+'|'+v.date+'|'+v.cents)));
 bytes[6]=(bytes[6]&15)|128;bytes[8]=(bytes[8]&63)|128;
 const hex=Array.from(bytes.slice(0,16),x=>x.toString(16).padStart(2,'0')).join('');
 return hex.slice(0,8)+'-'+hex.slice(8,12)+'-'+hex.slice(12,16)+'-'+hex.slice(16,20)+'-'+hex.slice(20);
}
export function receiptIdentityConflict(identity:ReceiptIdentity|null|undefined,shopId:string){
 // Only an explicitly identified different shop is not a blocker.
 return !identity?.channel_account_id||identity.channel_account_id===shopId;
}
export function manualReceiptDuplicates<T extends {value:number|string;movement_date:string;entry?:ReceiptIdentity|null}>(rows:T[],input:ManualShopeeReceipt){
 const v=manualReceiptInput(input);
 return rows.filter(r=>r.movement_date===v.date&&moneyCents(r.value)===v.cents&&receiptIdentityConflict(r.entry,v.shopId));
}
