import {splitDelimited} from './mercadoPagoStatement.ts';
import {storedMoneyCents} from './manualMoney.ts';

// Collection report is commercial evidence, NEVER a bank statement.
export const isMercadoPagoCollection=(text:string)=>/\boperation_id\b/i.test(text)&&/\bnet_received_amount\b/i.test(text);
export type CollectionRow={
 operation_id:string; order_id:string; external_reference:string; tracking_number:string; item_id:string; sku:string;
 created_date:string; approved_date:string; release_date:string; status:string; status_detail:string; operation_type:string; marketplace:string; shipment_status:string;
 gross_cents:number|null; net_cents:number|null; mp_fee_cents:number|null; platform_fee_cents:number|null; shipping_cents:number|null; coupon_cents:number|null; financing_cents:number|null; refunded_cents:number|null;
 disputed:boolean;
};
const required=['operation_id','order_id','external_reference','tracking_number','item_id','seller_custom_field','date_created_short','date_approved_short','date_released_short','status','status_detail','operation_type','marketplace','shipment_status','transaction_amount','net_received_amount','mercadopago_fee','marketplace_fee','shipping_cost','coupon_fee','financing_fee','amount_refunded','claim_id','chargeback_id'];
const header=(s:string)=>{const v=s.trim().replace(/^\uFEFF/,'');return (v.match(/\(([a-z_]+)\)$/i)?.[1]??v).toLowerCase();};
const date=(v:string)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return '';const d=new Date(v+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v?v:'';};
const signed=(v:string)=>{const s=v.trim(),neg=s.startsWith('-'),n=storedMoneyCents(neg?s.slice(1):s);return n===null?null:neg?-n:n;};
export function collectionExportDate(filename:string):string{
 const m=filename.match(/^collection-(\d{4})(\d{2})(\d{2})\d{6}(?:[-_.]|$)/i);
 return m?date(m.slice(1,4).join('-')):'';
}
export function parseMercadoPagoCollection(text:string):CollectionRow[]{
 if(!isMercadoPagoCollection(text))throw Error('Selecione o relatório de vendas Mercado Pago (collection), não o extrato bancário.');
 let rows:string[][]|undefined,fields:string[]=[];
 for(const delimiter of [',',';','\t']){
  try{const parsed=splitDelimited(text.replace(/^\uFEFF/,''),delimiter).filter(row=>row.some(x=>x.trim()));
   const h=(parsed[0]??[]).map(header);
   if(required.every(k=>h.filter(x=>x===k).length===1)){rows=parsed;fields=h;break;}
  }catch{/* try other delimiter */}
 }
 if(!rows||rows.length<2)throw Error('Colunas obrigatórias não encontradas. Exporte o CSV original com todos os campos.');
 if(rows.length>301)throw Error('Utilize relatórios com até 300 operações por vez (reduza o período de exportação).');
 return rows.slice(1).map((row,i)=>{
  if(row.length!==fields.length)throw Error('Linha '+(i+2)+' tem estrutura CSV incompatível.');
  const get=(k:string)=>row[fields.indexOf(k)].trim();
  // Only financial and order identity fields leave the browser; no buyer data.
  return {operation_id:get('operation_id'),order_id:get('order_id'),external_reference:get('external_reference'),tracking_number:get('tracking_number'),item_id:get('item_id'),sku:get('seller_custom_field'),
   created_date:date(get('date_created_short')),approved_date:date(get('date_approved_short')),release_date:date(get('date_released_short')),status:get('status'),status_detail:get('status_detail'),operation_type:get('operation_type'),marketplace:get('marketplace'),shipment_status:get('shipment_status'),
   gross_cents:signed(get('transaction_amount')),net_cents:signed(get('net_received_amount')),mp_fee_cents:signed(get('mercadopago_fee')),platform_fee_cents:signed(get('marketplace_fee')),shipping_cents:signed(get('shipping_cost')),coupon_cents:signed(get('coupon_fee')),financing_cents:signed(get('financing_fee')),refunded_cents:signed(get('amount_refunded')),
   disputed:[get('claim_id'),get('chargeback_id')].some(x=>x!==''&&x!=='0')};
 });
}
