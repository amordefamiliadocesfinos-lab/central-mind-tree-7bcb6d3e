// Suggestions only: explicit origin, never infer payment or classify from free text.
type Origin = {type:string; purchase_order_id?:string|null; order_id?:string|null; notes?:string|null; sales_channel?:string|null; marketplace_account?:string|null};
type Category = {id:string;name:string;type:string;is_active:boolean};
export function suggestCategory(entry:Origin,categories:Category[]) {
 if(entry.purchase_order_id && entry.order_id) return null;
 let name:string|undefined;
 let reason:string|undefined;
 if(entry.type==='pagar' && entry.purchase_order_id) {name='Fornecedores';reason='Compra vinculada';}
 else if(entry.type==='pagar' && entry.order_id && entry.notes?.includes('FIN-F17:order-logistics')) {name='TRANSPORTE';reason='Despesa logística vinculada';}
 else if(entry.type==='receber' && entry.order_id && !entry.purchase_order_id && !entry.marketplace_account && !['marketplace','ecommerce','shopee'].includes((entry.sales_channel||'').toLowerCase())) {name='Vendas';reason='Pedido de venda vinculado';}
 if(!name) return null;
 const matches=categories.filter(c=>c.is_active && (c.type===entry.type||c.type==='ambos') && c.name.trim().toLowerCase()===name.toLowerCase());
 return matches.length===1?{id:matches[0].id, name:matches[0].name,reason}:null;
}

type LinkedOrigin=Origin&{
 purchase?:{status:string|null}|null;
 order?:{channel:string|null;channel_account_id:string|null;status:string|null;operational_status:string|null;deleted_at:string|null}|null;
};
export function reviewCategoryOrigin(entry:LinkedOrigin,categories:Category[]){
 const blocked=(reason:string)=>({state:'review' as const,reason,suggestion:null});
 if(entry.purchase_order_id&&entry.order_id)return blocked('Origens simultâneas; conferir vínculo.');
 if(entry.purchase_order_id){
  if(entry.type!=='pagar'||!entry.purchase?.status||['cancelado','cancelled'].includes(entry.purchase.status))return blocked('Compra não confirmada ou cancelada; conferir origem.');
  if(entry.purchase.status!=='recebido')return {state:'individual' as const,reason:'Compra ainda não confirmada como recebida; conferir individualmente.',suggestion:null};
  const suggestion=suggestCategory(entry,categories);
  if(suggestion)return {state:'linked' as const,reason:'Compra recebida vinculada',suggestion};
  return blocked('Categoria compatível não confirmada.');
 }
 if(entry.order_id){
  const o=entry.order;
  if(!o||!o.status||o.status==='cancelado'||o.operational_status==='cancelled'||o.deleted_at!==null)return blocked('Pedido cancelado, excluído ou não confirmado; encaminhar à revisão de integridade.');
  if(entry.type==='receber'&&o.status==='concluido'&&o.channel==='direto'&&o.channel_account_id===null){
   const suggestion=suggestCategory(entry,categories);
   if(suggestion)return {state:'linked' as const,reason:'Venda direta concluída vinculada',suggestion};
  }
  if(entry.type==='pagar'&&o.status==='concluido'){
   const suggestion=suggestCategory(entry,categories);
   if(suggestion)return {state:'individual' as const,reason:'Logística vinculada; conferir individualmente.',suggestion};
  }
  return {state:'individual' as const,reason:'Canal, estado ou categoria não confirmados para sugestão em lote.',suggestion:null};
 }
 return {state:'individual' as const,reason:'Sem origem vinculada; conferir documento e finalidade. Descrição isolada não determina categoria.',suggestion:null};
}
