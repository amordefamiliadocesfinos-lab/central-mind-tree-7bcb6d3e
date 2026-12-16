import {signedCents,type BankReview} from './personalBankImport.ts';
export type CompositeEvidence={kind:'card'|'transfer';group_id:string;amount:string;date:string;reversed:boolean;bank_id?:string;card_id?:string;external_id?:string;allocation?:{entry_id:string;amount:unknown}[];from_id?:string;to_id?:string;debit_external?:string;credit_external?:string};
export function compositeEnabled(raw:unknown,context:string):boolean{
 const r=raw as {contract?:string;context_id?:string;enabled?:boolean}|null;
 return !!r&&r.contract==='fin-mc-composite-v1'&&r.context_id===context&&r.enabled===true;
}
export function compositeGroup(raw:unknown,context:string,id:string):CompositeEvidence{
 if(!compositeEnabled(raw,context))throw Error('Contrato composto não confirmado.');
 const e=(raw as {evidence?:CompositeEvidence}).evidence;
 if(!e||e.group_id!==id||!['card','transfer'].includes(e.kind)||typeof e.reversed!=='boolean'||!/^\d{4}-\d{2}-\d{2}$/.test(e.date)||signedCents(e.amount)<=0)throw Error('Evidência composta inválida.');
 return e;
}
export function compositeReceipt(raw:unknown){
 const r=raw as {group_id?:string;replayed?:boolean;balance_after?:unknown;balance_before?:unknown;from_balance?:unknown;to_balance?:unknown}|null;
 if(!r||typeof r.group_id!=='string'||!/^[0-9a-f-]{36}$/i.test(r.group_id)||typeof r.replayed!=='boolean')throw Error('Recibo composto não confirmado.');
 return {...r,group_id:r.group_id,replayed:r.replayed};
}
export function verifyTransferGroup(e:CompositeEvidence,from:string,to:string,out:BankReview,incoming:BankReview){
 if(e.kind!=='transfer'||e.reversed||e.from_id!==from||e.to_id!==to||e.debit_external!==out.fact.external_id||e.credit_external!==incoming.fact.external_id||out.fact.type!=='pagar'||incoming.fact.type!=='receber'||out.cents!==incoming.cents||e.date!==out.fact.movement_date||e.date!==incoming.fact.movement_date||signedCents(e.amount)!==out.cents)throw Error('Evidência da transferência diverge da seleção.');
}
export type Allocation={entry_id:string;amount:string};
export function verifyCardGroup(e:CompositeEvidence,bank:string,card:string,row:BankReview,allocations:readonly Allocation[]){
 const key=(a:{entry_id:string;amount:unknown})=>a.entry_id+':'+signedCents(a.amount);
 if(e.kind!=='card'||e.reversed||e.bank_id!==bank||e.card_id!==card||e.external_id!==row.fact.external_id||row.fact.type!=='pagar'||e.date!==row.fact.movement_date||signedCents(e.amount)!==row.cents||!Array.isArray(e.allocation)||JSON.stringify(e.allocation.map(key).sort())!==JSON.stringify(allocations.map(key).sort()))throw Error('Evidência da quitação diverge da seleção.');
}
export function allocationTotal(rows:readonly Allocation[]){
 if(new Set(rows.map(x=>x.entry_id)).size!==rows.length)throw Error('Compra repetida.');
 const cents=rows.map(x=>signedCents(x.amount));const total=cents.reduce((a,b)=>a+b,0);
 if(cents.some(x=>x<=0)||!Number.isSafeInteger(total))throw Error('Alocação inválida.');
 return total;
}
