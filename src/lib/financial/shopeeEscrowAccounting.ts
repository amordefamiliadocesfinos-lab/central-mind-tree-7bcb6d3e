// Display each documented Shopee order-level observation separately.
// Some are alternative bases or gross/net/offset variants: never sum columns.
export const ESCROW_ACCOUNTING_LABELS = [
  {
    "key": "buyer_total_amount",
    "label": "Total pago pelo comprador",
    "group": "base"
  },
  {
    "key": "order_original_price",
    "label": "Preço original dos itens",
    "group": "base"
  },
  {
    "key": "order_selling_price",
    "label": "Preço de venda dos itens",
    "group": "base"
  },
  {
    "key": "order_discounted_price",
    "label": "Preço dos itens após descontos",
    "group": "base"
  },
  {
    "key": "original_cost_of_goods_sold",
    "label": "Base inicial dos itens (Shopee)",
    "group": "base"
  },
  {
    "key": "cost_of_goods_sold",
    "label": "Valor final dos itens pago pelo comprador",
    "group": "base"
  },
  {
    "key": "order_seller_discount",
    "label": "Desconto do vendedor no pedido",
    "group": "promo"
  },
  {
    "key": "seller_discount",
    "label": "Desconto do vendedor (observação final)",
    "group": "promo"
  },
  {
    "key": "shopee_discount",
    "label": "Desconto/rebate Shopee (observação final)",
    "group": "promo"
  },
  {
    "key": "original_shopee_discount",
    "label": "Desconto/rebate Shopee inicial",
    "group": "promo"
  },
  {
    "key": "voucher_from_seller",
    "label": "Voucher do vendedor",
    "group": "promo"
  },
  {
    "key": "voucher_from_shopee",
    "label": "Voucher da Shopee",
    "group": "promo"
  },
  {
    "key": "voucher_from_external_party",
    "label": "Voucher de terceiro",
    "group": "promo"
  },
  {
    "key": "remaining_voucher",
    "label": "Voucher Shopee restante após compensações",
    "group": "promo"
  },
  {
    "key": "pix_discount",
    "label": "Desconto PIX",
    "group": "promo"
  },
  {
    "key": "coins",
    "label": "Moedas usadas pelo comprador",
    "group": "promo"
  },
  {
    "key": "payment_promotion",
    "label": "Promoção de pagamento",
    "group": "promo"
  },
  {
    "key": "seller_coin_cash_back",
    "label": "Moedas custeadas pelo vendedor",
    "group": "promo"
  },
  {
    "key": "seller_product_rebate_amount",
    "label": "Rebate custeado pelo vendedor",
    "group": "promo"
  },
  {
    "key": "seller_product_rebate_commission_offset",
    "label": "Compensação na comissão pelo rebate",
    "group": "promo"
  },
  {
    "key": "seller_product_rebate_service_offset",
    "label": "Compensação no serviço pelo rebate",
    "group": "promo"
  },
  {
    "key": "commission_fee",
    "label": "Comissão bruta",
    "group": "fees"
  },
  {
    "key": "net_commission_fee",
    "label": "Comissão líquida (BR)",
    "group": "fees"
  },
  {
    "key": "service_fee",
    "label": "Serviço bruto",
    "group": "fees"
  },
  {
    "key": "net_service_fee",
    "label": "Serviço líquido (BR)",
    "group": "fees"
  },
  {
    "key": "seller_transaction_fee",
    "label": "Taxa transacional do vendedor",
    "group": "fees"
  },
  {
    "key": "seller_order_processing_fee",
    "label": "Processamento do pedido",
    "group": "fees"
  },
  {
    "key": "order_ams_commission_fee",
    "label": "Comissão de afiliados",
    "group": "fees"
  },
  {
    "key": "pay_per_sale",
    "label": "Ads por venda",
    "group": "fees"
  },
  {
    "key": "sspl_fee",
    "label": "Taxa SPayLater",
    "group": "fees"
  },
  {
    "key": "shipping_seller_protection_fee_amount",
    "label": "Proteção de envio do vendedor",
    "group": "fees"
  },
  {
    "key": "ads_escrow_top_up_fee_or_technical_support_fee",
    "label": "Ads / suporte técnico (campo conjunto)",
    "group": "fees"
  },
  {
    "key": "buyer_paid_shipping_fee",
    "label": "Frete pago pelo comprador",
    "group": "shipping"
  },
  {
    "key": "actual_shipping_fee",
    "label": "Frete efetivo total",
    "group": "shipping"
  },
  {
    "key": "final_shipping_fee",
    "label": "Frete final ajustado do vendedor",
    "group": "shipping"
  },
  {
    "key": "estimated_shipping_fee",
    "label": "Frete estimado",
    "group": "shipping"
  },
  {
    "key": "shopee_shipping_rebate",
    "label": "Subsídio de frete Shopee",
    "group": "shipping"
  },
  {
    "key": "seller_shipping_discount",
    "label": "Desconto de frete do vendedor",
    "group": "shipping"
  },
  {
    "key": "reverse_shipping_fee",
    "label": "Frete reverso",
    "group": "shipping"
  },
  {
    "key": "final_return_to_seller_shipping_fee",
    "label": "Frete final de devolução ao vendedor",
    "group": "shipping"
  },
  {
    "key": "seller_return_refund",
    "label": "Ajuste por devolução do vendedor",
    "group": "adjustments"
  },
  {
    "key": "seller_lost_compensation",
    "label": "Compensação por perda",
    "group": "adjustments"
  },
  {
    "key": "drc_adjustable_refund",
    "label": "Reembolso ajustável",
    "group": "adjustments"
  },
  {
    "key": "return_handling_fee",
    "label": "Taxa de tratamento da devolução",
    "group": "adjustments"
  },
  {
    "key": "total_adjustment_amount",
    "label": "Ajustes totais do pedido",
    "group": "adjustments"
  },
  {
    "key": "escrow_amount",
    "label": "Escrow antes dos ajustes",
    "group": "adjustments"
  },
  {
    "key": "escrow_amount_after_adjustment",
    "label": "Escrow informado após ajustes",
    "group": "adjustments"
  }
] as const;
export type EscrowAccountingField=typeof ESCROW_ACCOUNTING_LABELS[number]['key'];
export type EscrowAccountingObservations=Partial<Record<EscrowAccountingField,number>>;
export function normalizeEscrowAccounting(v:unknown):EscrowAccountingObservations|undefined {
 if(!v||typeof v!=='object'||Array.isArray(v))return undefined;
 const source=v as Record<string,unknown>,result:EscrowAccountingObservations={};
 for(const {key} of ESCROW_ACCOUNTING_LABELS){const n=source[key];if(typeof n==='number'&&Number.isSafeInteger(n))result[key]=n;}
 return Object.keys(result).length?result:undefined;
}
export function summarizeEscrowAccounting(observations:(EscrowAccountingObservations|undefined)[]){
 return ESCROW_ACCOUNTING_LABELS.map(f=>{
  const values=observations.flatMap(o=>typeof o?.[f.key]==='number'&&Number.isSafeInteger(o[f.key])?[o[f.key]!]:[]);
  const sum=values.reduce((a,b)=>a+b,0);
  return {...f,count:values.length,value:values.length&&Number.isSafeInteger(sum)?sum:null};
 });
}
