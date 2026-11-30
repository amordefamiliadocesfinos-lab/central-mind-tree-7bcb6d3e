import { moneyCents, remainingCents } from './manualMoney.ts';
export type PaymentReadback={id:string;type:string;lifecycle_status:string;value:number|string;value_paid:number|string|null;payment_date:string|null;contact_id:string|null;order_id:string|null};
export function confirmedLegacyReceipt(row:PaymentReadback|null,expected:{entryId:string;contactId:string;orderId:string;date?:string;value?:number|string}){
 if(!row||row.id!==expected.entryId||row.type!=='receber'||row.lifecycle_status!=='active'||!row.contact_id||!row.order_id||row.contact_id!==expected.contactId||row.order_id!==expected.orderId||row.value_paid===null)return null;
 const cents=moneyCents(row.value);
 const date=row.payment_date;
 if(cents===null||cents===0||remainingCents(row.value,row.value_paid)!==0||!date||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date)return null;
 if((expected.date&&expected.date!==date)||(expected.value!==undefined&&moneyCents(expected.value)!==cents))return null;
 return {externalId:'financial-entry:'+row.id+':paid',contactId:row.contact_id,metadata:{financialEntryId:row.id,orderId:row.order_id,paymentDate:date,amount:cents/100}};
}
