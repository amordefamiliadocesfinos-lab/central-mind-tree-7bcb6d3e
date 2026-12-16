import {signedCents,type BankReview} from './personalBankImport.ts';
export type ReconcileEntry={id:string;context_id:string;account_id:string|null;type:string;description:string;due_date:string;value:string|number;value_paid:string|number;lifecycle_status:string;is_conciliated:boolean;import_source:string|null;value_supplier_credit:string|number;value_historical_settlement:string|number;order_id:string|null;purchase_order_id:string|null;external_freight_purchase_order_id:string|null};
export type ReconcileMovement={id:string;context_id:string;account_id:string|null;entry_id:string;movement_date:string;value:string|number;import_hash:string|null;import_external_id:string|null};
export type ReconcileTarget={mode:'entry'|'movement';id:string;entryId:string;description:string;date:string;amount:number};
const cents=(v:unknown)=>{try{return signedCents(v);}catch{return null;}};
const dateDistance=(a:string,b:string)=>Math.abs(Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/86400000;
export function reconciliationTargets(context:string,account:string,row:BankReview,entries:readonly ReconcileEntry[],movements:readonly ReconcileMovement[]):ReconcileTarget[]{
 if(row.review==='card')return [];
 const valid=entries.filter(e=>e.context_id===context&&(e.account_id===null||e.account_id===account)&&e.type===row.fact.type&&e.lifecycle_status==='active'&&e.import_source!=='extrato_cartao'&&cents(e.value_supplier_credit)===0&&cents(e.value_historical_settlement)===0&&!e.order_id&&!e.purchase_order_id&&!e.external_freight_purchase_order_id&&cents(e.value)!==null&&cents(e.value_paid)!==null&&cents(e.value_paid)!>=0&&cents(e.value_paid)!<=cents(e.value)!);
 const byId=new Map(valid.map(e=>[e.id,e]));
 const exact=movements.filter(m=>m.context_id===context&&m.account_id===account&&m.movement_date===row.fact.movement_date&&cents(m.value)===row.cents&&byId.has(m.entry_id));
 const targets:ReconcileTarget[]=exact.filter(m=>m.import_hash===null).map(m=>({mode:'movement',id:m.id,entryId:m.entry_id,description:byId.get(m.entry_id)!.description,date:m.movement_date,amount:row.cents}));
 // When any same-account exact movement exists, never suggest creating another movement.
 if(exact.length)return targets;
 for(const e of valid){
  const remaining=cents(e.value)!-cents(e.value_paid)!;
  if(!e.is_conciliated&&remaining>=row.cents&&dateDistance(e.due_date,row.fact.movement_date)<=7)targets.push({mode:'entry',id:e.id,entryId:e.id,description:e.description,date:e.due_date,amount:remaining});
 }
 return targets;
}
export function validateReconcileReceipt(raw:unknown,target:ReconcileTarget,row:BankReview){
 const r=raw as {contract?:string;entry_id?:string;movement_id?:string;replayed?:boolean;balance_before?:unknown;balance_after?:unknown};
 if(!r||r.contract!=='fin-mc-reconcile-v1'||r.entry_id!==target.entryId||!r.movement_id||(target.mode==='movement'&&r.movement_id!==target.id)||typeof r.replayed!=='boolean')throw Error('Recibo de conciliação inválido.');
 const balance=signedCents(r.balance_after);
 if(!r.replayed){const expected=target.mode==='movement'?0:row.fact.type==='receber'?row.cents:-row.cents;if(balance-signedCents(r.balance_before)!==expected)throw Error('Variação de saldo divergente no recibo.');}
 return {entryId:r.entry_id,movementId:r.movement_id,replayed:r.replayed,balance};
}
export function verifyReconciledMovement(m:ReconcileMovement|null,context:string,account:string,row:BankReview,receipt:ReturnType<typeof validateReconcileReceipt>){
 if(!m||m.id!==receipt.movementId||m.entry_id!==receipt.entryId||m.context_id!==context||m.account_id!==account||m.movement_date!==row.fact.movement_date||cents(m.value)!==row.cents||m.import_external_id!==row.fact.external_id||!m.import_hash||!/^[a-f0-9]{64}$/.test(m.import_hash))throw Error('Evidência registrada não confirmada. Confira antes de repetir.');
}
