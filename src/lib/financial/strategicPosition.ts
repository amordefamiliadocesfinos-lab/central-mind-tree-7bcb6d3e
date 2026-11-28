// Current registered position, not bank-confirmed or historical balance.
export type PositionAccount={id:string;type:string;current_balance:number|string;is_active:boolean};
export type PositionEntry={id:string;type:string;value:number|string;value_paid:number|string;due_date:string};
export function strategicPosition(accounts:PositionAccount[],entries:PositionEntry[],today:string){
 const ids=new Set<string>();let cash=0,card=0,payable=0,receivable=0,duePayable=0,dueReceivable=0;
 for(const a of accounts){if(ids.has(a.id))throw Error('Conta duplicada.');ids.add(a.id);if(!a.is_active)continue;const v=Number(a.current_balance);if(!Number.isFinite(v))throw Error('Saldo inválido.');if(a.type==='banco'||a.type==='caixa')cash+=v;else if(a.type==='cartao')card+=v;else throw Error('Tipo de conta desconhecido.');}
 ids.clear();
 for(const e of entries){if(ids.has(e.id))throw Error('Obrigação duplicada.');ids.add(e.id);const v=Number(e.value),p=Number(e.value_paid);if(!Number.isFinite(v)||!Number.isFinite(p)||!['pagar','receber'].includes(e.type)||!e.due_date)throw Error('Obrigação inválida.');const r=Math.max(0,v-p);if(e.type==='pagar'){payable+=r;if(e.due_date<=today)duePayable+=r;}else{receivable+=r;if(e.due_date<=today)dueReceivable+=r;}}
 return {cash,card,payable,receivable,duePayable,dueReceivable,coverage:duePayable>0?cash/duePayable:null,afterDue:cash-duePayable};
}
