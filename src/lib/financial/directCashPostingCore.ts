import {moneyCents,requirePositiveMoney} from './manualMoney.ts';

type PostingInput={id?:string;value:number;account_id?:string|null;channel_account_id?:string|null;notes?:string|null};
type Reply<T>={data:T|null;error:unknown};
type Movement={id:string;entry_id:string;account_id:string|null;value:number|string;movement_date:string};
type Paid={id:string;value:number|string;value_paid:number|string;payment_date:string|null;account_id:string|null;channel_account_id:string|null;is_conciliated:boolean|null};
export type DirectCashAdapter<P extends PostingInput>={
 create:(payload:P&{payment_date:null})=>PromiseLike<Reply<{id:string}>>;
 move:(payload:{entry_id:string;account_id:string;value:number;movement_date:string;notes?:string|null})=>PromiseLike<Reply<Movement>>;
 finish:(id:string,date:string)=>PromiseLike<Reply<Paid>>;
};
// Preserve the existing three-call legacy writer. Not an atomic transaction.
// Stop on any uncertain response; never retry or compensate automatically.
export async function executeDirectCash<P extends PostingInput>(payload:P,date:string,adapter:DirectCashAdapter<P>){
 const cents=requirePositiveMoney(payload.value);
 if(!payload.account_id||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date)throw Error('Conta financeira ou data do movimento inválida.');
 const {data:entry,error:entryError}=await adapter.create({...payload,payment_date:null});
 if(entryError||!entry||!entry.id||(payload.id&&entry.id!==payload.id))throw Error('Criação da obrigação não confirmada.'+(payload.id?' Referência: '+payload.id:''));
 const {data:movement,error:movError}=await adapter.move({entry_id:entry.id,account_id:payload.account_id,value:payload.value,movement_date:date,notes:payload.notes});
 if(movError||!movement||movement.entry_id!==entry.id||movement.account_id!==payload.account_id||!movement.id||moneyCents(movement.value)!==cents||movement.movement_date!==date)throw Error('Obrigação registrada; movimento não confirmado. Referência: '+entry.id);
 const {data:paid,error:paidError}=await adapter.finish(entry.id,date);
 if(paidError||!paid||paid.id!==entry.id||moneyCents(paid.value)!==cents||moneyCents(paid.value_paid)!==cents||paid.payment_date!==date||paid.account_id!==payload.account_id||(payload.channel_account_id&&paid.channel_account_id!==payload.channel_account_id)||paid.is_conciliated!==false)throw Error('Movimento registrado, mas quitação não confirmada. Referência: '+entry.id);
 return {entryId:entry.id,movementId:movement.id};
}
