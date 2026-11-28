type OriginEntry={order_id?:string|null;purchase_order_id?:string|null;contact_id?:string|null;production_origin?:{closing_id:string}|null};
export function financialOriginLinks(entry:OriginEntry){
 const links:{label:string;to:string}[]=[];
 if(entry.order_id)links.push({label:'Pedido de venda',to:'/operacoes?tab=orders&orderId='+encodeURIComponent(entry.order_id)});
 if(entry.purchase_order_id)links.push({label:'Pedido de compra',to:'/operacoes?tab=purchases&purchaseId='+encodeURIComponent(entry.purchase_order_id)});
 if(entry.production_origin?.closing_id)links.push({label:'Fechamento de produção',to:'/operacoes?tab=production&closingId='+encodeURIComponent(entry.production_origin.closing_id)});
 if(entry.contact_id)links.push({label:'Contato vinculado',to:'/contatos?contact='+encodeURIComponent(entry.contact_id)});
 return links;
}
