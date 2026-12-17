import {logisticsEvidence} from './commercialEvidence';
export type LogisticsEntry={id:string;order_id:string;value:number;value_paid:number;is_conciliated:boolean};
export type LogisticsMovement={id:string;entry_id:string;value:number};
export function orderLogisticsEvidence(orderId:string,entries:LogisticsEntry[],movements:LogisticsMovement[],sharedEntryIds:string[]){
 if(!entries.length)return null;
 const own=entries.every(e=>e.order_id===orderId&&!sharedEntryIds.includes(e.id));
 const subtotal=own?logisticsEvidence(entries):null;
 if(!subtotal)return {cost:null,paid:null,movementTotal:null,conciliated:null,ids:[],movementIds:[],issue:'Vínculo ou valor inconsistente; revisar origem logística.'};
 const valid=movements.every(m=>entries.some(e=>e.id===m.entry_id)&&m.value!=null&&Number.isFinite(Number(m.value))&&Number(m.value)>0)&&new Set(movements.map(m=>m.id)).size===movements.length;
 const cents=(n:number)=>Math.round(Number(n)*100);
 const matches=valid&&entries.every(e=>movements.filter(m=>m.entry_id===e.id).reduce((sum,m)=>sum+cents(m.value),0)===cents(e.value_paid));
 return {...subtotal,movementTotal:matches?movements.reduce((sum,m)=>sum+cents(m.value),0)/100:null,conciliated:entries.filter(e=>e.is_conciliated).length,movementIds:matches?movements.map(m=>m.id):[],issue:matches?null:'Baixas registradas e movimentos precisam de conferência.'};
}
