// FIN-RC01-D: classify the full payout composition by exact shop + order,
// independently of the manager's due-date filter. No new receivable or baixa.
import {storedMoneyCents as moneyCents} from './manualMoney.ts';
export type PayoutOrderKey={shopId:string;orderSn:string};
export type PayoutCoreOrder={id:string;order_number:string|null;internal_order_number:string|null;channel:string;channel_account_id:string|null;status:string;operational_status:string|null;deleted_at:string|null};
export type PayoutCoreReceipt={id:string;order_id:string;channel_account_id:string|null;sales_channel:string|null;lifecycle_status:string;due_date:string;value:string;value_paid:string;value_supplier_credit:string|null;value_historical_settlement:string|null;import_source?:string|null;is_conciliated?:boolean};
export type PayoutExistingLink={id:string;order_id:string};
type OrderState='open'|'open_difference'|'no_receivable'|'not_found'|'closed'|'review';
export type PayoutOrderStatus={state:OrderState;label:string;internalNumber:string|null;open:number|null;dueDate:string|null;orderId?:string;receiptId?:string;receiptSource?:string|null;operationalStatus?:string|null};
export const payoutOrderKey=(shopId:string,orderSn:string)=>JSON.stringify([shopId,orderSn]);

export function classifyPayoutOrders(keys:PayoutOrderKey[],orders:PayoutCoreOrder[],receipts:PayoutCoreReceipt[],links:PayoutExistingLink[],settlements:PayoutExistingLink[]){
 const result:Record<string,PayoutOrderStatus>={};
 const byKey=new Map<string,PayoutCoreOrder[]>(),byOrder=new Map<string,PayoutCoreReceipt[]>();
 for(const o of orders){
  if(o.channel!=='shopee'||!o.channel_account_id||!o.order_number)continue;
  const key=payoutOrderKey(o.channel_account_id,o.order_number);byKey.set(key,[...(byKey.get(key)??[]),o]);
 }
 for(const e of receipts)byOrder.set(e.order_id,[...(byOrder.get(e.order_id)??[]),e]);
 const linked=new Set([...links,...settlements].map(x=>x.order_id));
 for(const k of keys){
  const key=payoutOrderKey(k.shopId,k.orderSn),matches=byKey.get(key)??[];
  const status=(state:OrderState,label:string,internalNumber:string|null=null,open:number|null=null,dueDate:string|null=null)=>{result[key]={state,label,internalNumber,open,dueDate};};
  if(!matches.length){status('not_found','Pedido não localizado no Painel');continue;}
  if(matches.length!==1){status('review','Identidade de pedido ambígua');continue;}
  const o=matches[0],num=o.internal_order_number;
  if(o.deleted_at||['cancelado','cancelled','devolvido','refunded'].includes(o.status)||o.operational_status==='cancelled'){status('review','Pedido cancelado, devolvido ou excluído',num);continue;}
  const all=byOrder.get(o.id)??[],active=all.filter(e=>e.lifecycle_status==='active');
  if(linked.has(o.id)){status('review','Vínculo financeiro ou repasse já existente',num);continue;}
  if(!all.length){status('no_receivable','Pedido localizado · sem recebível cadastrado',num);continue;}
  if(active.length!==1||all.length!==1){status('review','Recebível inativo ou múltiplos registros',num);continue;}
  const e=active[0];
  if(e.channel_account_id!==k.shopId||e.sales_channel!=='shopee'){status('review','Identidade financeira divergente',num);continue;}
  const vals=[e.value,e.value_paid,e.value_supplier_credit??0,e.value_historical_settlement??0].map(moneyCents);
  if(vals.some(v=>v===null)){status('review','Valores financeiros inválidos',num);continue;}
  const [gross,paid,credit,historical]=vals as number[],open=gross-paid-credit-historical;
  if(gross<=0||!Number.isSafeInteger(open)||open<0){status('review','Saldo financeiro incompatível',num);continue;}
  if(open===0){status('closed','Recebível sem saldo em aberto',num,open,e.due_date);continue;}
  if(paid>0||credit>0||historical>0){status('review','Recebível parcialmente liquidado',num,open,e.due_date);continue;}
  if(e.is_conciliated===true){status('review','Recebível marcado conciliado com saldo em aberto',num,open,e.due_date);continue;}
  status('open','Recebível em aberto',num,open,e.due_date);
  result[key]={...result[key],orderId:o.id,receiptId:e.id,receiptSource:e.import_source,operationalStatus:o.operational_status};
 }
 return result;
}
export function resolvePayoutOrder(status:PayoutOrderStatus|undefined,net:number):PayoutOrderStatus{
 if(!status)return {state:'review',label:'Situação ainda não consultada',internalNumber:null,open:null,dueDate:null};
 if(status.state==='open'&&status.open!==null){
  if(net>status.open)return {...status,state:'review',label:'Líquido supera o saldo registrado'};
  return net===status.open?{...status,label:'Em aberto · líquido igual ao saldo'}:{...status,state:'open_difference',label:'Em aberto · diferença entre líquido e saldo'};
 }
 return status;
}
export function summarizePayoutOrders(shopId:string,orders:{orderSn:string;amountCents:number}[],statuses:Record<string,PayoutOrderStatus>){
 const totals={open:{count:0,cents:0},open_difference:{count:0,cents:0},no_receivable:{count:0,cents:0},not_found:{count:0,cents:0},closed:{count:0,cents:0},review:{count:0,cents:0}};
 for(const o of orders){const state=resolvePayoutOrder(statuses[payoutOrderKey(shopId,o.orderSn)],o.amountCents).state;totals[state].count++;totals[state].cents+=o.amountCents;}
 return totals;
}

