type OrderState={id:string;status:string|null;operational_status:string|null;deleted_at:string|null};
type EntryState={id:string;order_id:string|null;type:string;value:number|string;value_paid:number|string;is_conciliated:boolean};
type Link={order_id:string;financial_entry_id:string;allocated_value:number|string};
export function isCancelledOrder(order:OrderState){
 return order.deleted_at!==null||order.status==='cancelado'||order.operational_status==='cancelled';
}
export function canRegularizeOrder(order:OrderState){
 return typeof order.status==='string'&&order.status.trim()!==''&&!isCancelledOrder(order);
}
export function reviewCancelledOrders(orders:OrderState[],entries:EntryState[],links:Link[]){
 const byOrder=new Map<string,EntryState[]>(),byLink=new Map<string,Link[]>();
 for(const e of entries){if(e.order_id)byOrder.set(e.order_id,[...(byOrder.get(e.order_id)??[]),e]);}
 for(const l of links)byLink.set(l.order_id,[...(byLink.get(l.order_id)??[]),l]);
 return orders.filter(isCancelledOrder).map(order=>{
  const direct=byOrder.get(order.id)??[],allocated=byLink.get(order.id)??[];
  const invalid=direct.some(e=>!['pagar','receber'].includes(e.type)||!Number.isFinite(Number(e.value))||!Number.isFinite(Number(e.value_paid))||Number(e.value)<=0||Number(e.value_paid)<0||Number(e.value_paid)>Number(e.value));
  const paid=direct.filter(e=>Number(e.value_paid)>0||e.is_conciliated);
  return {orderId:order.id,direct,allocated,needsReview:direct.length>0||allocated.length>0,
   classification:invalid?'inconsistente':allocated.length?'vinculo_compartilhado':paid.length?'pagamento_ou_conciliacao_registrado':direct.length?'obrigacao_ativa':'sem_vinculo_visivel'};
 });
}
