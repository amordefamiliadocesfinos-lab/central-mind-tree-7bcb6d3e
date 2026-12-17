import {orderLogisticsEvidence} from './orderLogisticsEvidence';
function eq(a:unknown,b:unknown){if(!Object.is(a,b))throw Error(String(a)+' != '+String(b));}
const e={id:'f',order_id:'o',value:35,value_paid:20,is_conciliated:false};
const m={id:'m',entry_id:'f',value:20};
const a=orderLogisticsEvidence('o',[e],[m],[])!;
eq(a.cost,35);eq(a.paid,20);eq(a.movementTotal,20);eq(a.conciliated,0);
eq(orderLogisticsEvidence('o',[e],[],[])!.movementTotal,null);
eq(orderLogisticsEvidence('o',[e],[m,m],[])!.movementTotal,null);
eq(orderLogisticsEvidence('o',[e],[m],['f'])!.cost,null);
eq(orderLogisticsEvidence('x',[e],[m],[])!.cost,null);
eq(orderLogisticsEvidence('o',[e,e],[m],[])!.cost,null);
eq(orderLogisticsEvidence('o',[{...e,value_paid:0}],[],[])!.movementTotal,0);
eq(orderLogisticsEvidence('o',[],[],[]),null);
console.log('orderLogisticsEvidence OK');
