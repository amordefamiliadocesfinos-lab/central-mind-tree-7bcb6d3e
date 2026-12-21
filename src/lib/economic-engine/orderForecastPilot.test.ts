import { orderForecastPilotEnabled, readMatchingOrderForecastRevision, forecastReceiptId, type PilotOrder } from './orderForecastPilot';

const equal=(actual:unknown,expected:unknown,label:string)=>{
  if(!Object.is(actual,expected))throw new Error(label+': '+String(actual)+' expected '+String(expected));
};
const id='00000000-0000-4000-a000-000000000001';
const revision='a'.repeat(64);
const items=[
  {id:'white',order_id:id,product_id:'alfajor',variant_id:'white',quantity:72,physical_unit_label:'un',unit_price:.75,
    commercial_presentation_id:'mix',commercial_quantity:8,commercial_conversion_factor:9,commercial_unit_label:'bandeja',commercial_group_id:'g1'},
  {id:'dark',order_id:id,product_id:'alfajor',variant_id:'dark',quantity:72,physical_unit_label:'un',unit_price:.75,
    commercial_presentation_id:'mix',commercial_quantity:8,commercial_conversion_factor:9,commercial_unit_label:'bandeja',commercial_group_id:'g1'},
];
const order:PilotOrder={id,channel:'whatsapp',status:'pendente',operational_status:'preparing',order_date:'2026-12-21',
  total_value:108,shipping_amount:0,discount_amount:0,operational_destination:'entrega_propria',items};
const lines=[...items].reverse().map(i=>({
  id:i.id,productId:i.product_id,variantId:i.variant_id,physicalQuantity:i.quantity,physicalUnit:i.physical_unit_label,
  unitPrice:i.unit_price,presentationId:i.commercial_presentation_id,commercialQuantity:i.commercial_quantity,
  conversionFactor:i.commercial_conversion_factor,commercialUnit:i.commercial_unit_label,groupId:i.commercial_group_id,
}));
const basis={orderId:id,channel:'whatsapp',channelAccountId:null,orderDate:'2026-12-21',deliveryDate:null,total:108,shipping:0,discount:0,
  destination:'entrega_propria',logisticsMode:null,lines};
equal(orderForecastPilotEnabled(order,undefined),false,'disabled by default');
equal(orderForecastPilotEnabled(order,true),false,'invalid flag');
equal(orderForecastPilotEnabled({...order,id:'other'},'true'),false,'invalid order identity');
equal(orderForecastPilotEnabled(order,'true'),true,'client flag only enables an eligibility check');
equal(orderForecastPilotEnabled({...order,status:'cancelado'},'true'),false,'cancelled');
equal(orderForecastPilotEnabled({...order,operational_status:'cancelled'},'true'),false,'cancelled operation');
equal(readMatchingOrderForecastRevision([{revision,order_basis:basis}],order),revision,'same basis, different row order');
for(const b of [{...basis,channel:'shopee'},{...basis,channelAccountId:'other'},{...basis,shipping:1},
  {...basis,discount:1},{...basis,destination:'retirada_fabrica'},{...basis,orderId:'other'},
  {...basis,lines:[lines[0],lines[0]]},{...basis,lines:[lines[0]]},
  ...[{physicalQuantity:73},{unitPrice:1},{variantId:'wrong'},{commercialQuantity:9},
    {conversionFactor:18},{groupId:'different'},{physicalUnit:'kg'},{presentationId:'simple'}].map(p=>({...basis,lines:[lines[0],{...lines[1],...p}]}))]){
  equal(readMatchingOrderForecastRevision([{revision,order_basis:b}],order),null,'mismatched source');
}
equal(readMatchingOrderForecastRevision([{revision:'bad',order_basis:basis}],order),null,'revision syntax');
equal(readMatchingOrderForecastRevision([],order),null,'stale or missing response');
equal(forecastReceiptId(id),id,'valid returned record');
equal(forecastReceiptId({id}),null,'not accepted without valid receipt');
console.log('economic-engine/orderForecastPilot.test: OK');
