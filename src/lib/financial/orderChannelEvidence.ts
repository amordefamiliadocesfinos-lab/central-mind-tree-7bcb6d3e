import {attributedFee} from './commercialEvidence';
export type ChannelEvidenceOrder={id:string;channel:string;channel_account_id:string|null;total_value:unknown;discount_amount?:unknown;shipping_amount?:unknown;marketplace_metadata?:unknown};
export type ChannelSettlement={id:string;settlement_id:string;order_id:string;gross_value:unknown;fee_value:unknown;net_value:unknown;created_at?:string;settlement:any};
function cents(value:unknown):number|null{
 if(typeof value!=='number'&&typeof value!=='string')return null;
 if(typeof value==='string'&&!/^\d+(?:\.\d+)?$/.test(value.trim()))return null;
 const n=Number(value),v=Math.round(n*100);
 return Number.isFinite(n)&&n>=0&&Number.isSafeInteger(v)&&Math.abs(n*100-v)<0.000001?v:null;
}
const money=(v:number|null)=>v===null?null:v/100;
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/i.test(v);
const channelKey=(v:unknown)=>String(v??'').toLowerCase().trim().replace(/\s+/g,'_');
export function orderChannelEvidence(order:ChannelEvidenceOrder,links:ChannelSettlement[],settlementOrderCount:number|null){
 const pending:string[]=[];
 const link=links.length===1?links[0]:null, settlement=link?.settlement;
 const identity=!!(link&&link.order_id===order.id&&settlement?.id===link.settlement_id&&order.channel_account_id&&settlement.channel_account_id===order.channel_account_id&&channelKey(settlement.marketplace)===channelKey(order.channel));
 const aggregateFee=identity?attributedFee(link,settlement,settlementOrderCount,order.channel_account_id,false):null;
 const lg=cents(link?.gross_value),ln=cents(link?.net_value),lf=cents(link?.fee_value);
 const sg=cents(settlement?.gross_value),sn=cents(settlement?.net_value),sf=cents(settlement?.fee_value);
 const allocated=identity&&aggregateFee!==null&&lg!==null&&ln!==null&&lf!==null&&lg-ln===lf&&cents(aggregateFee)===lf&&
  (settlementOrderCount===1?sg===lg&&sn===ln&&sf===lf:typeof settlementOrderCount==='number'&&settlementOrderCount>1&&sg!==null&&sn!==null&&sf!==null&&sg-sn===sf&&lg<=sg&&ln<=sn&&lf<=sf);
 const internal=cents(order.total_value);
 const reportedGross=allocated?lg:null,reportedNet=allocated?ln:null;
 if(links.length>1)pending.push('multiple_settlements');
 else if(link&&!identity)pending.push('settlement_identity');
 else if(link&&!allocated)pending.push('settlement_allocation');
 if(allocated&&internal!==reportedGross)pending.push('settlement_gross_basis');
 if(!link)pending.push('settlement_missing');
 const root=order.marketplace_metadata as any;
 const doc=root?.fin_op_marketplace_v1, f=doc?.financial;
 // Existing Financeiro metadata is evidence, never a new ledger. Only the
 // owner-confirmed dual-report pilot qualifies for a disaggregated ML subtotal.
 const provenance=order.channel==='mercado_livre'&&!!order.channel_account_id&&doc?.schema==='fin_op_marketplace_pilot_v1'&&doc?.authority==='proprietario_confirmou_vinculo_2026-12-16'&&hash(doc?.source_sales_sha256)&&hash(doc?.source_payments_sha256);
 const gross=cents(f?.product_gross),fee=cents(f?.ml_sale_fee),shipping=cents(f?.ml_shipping_fee),shippingRevenue=cents(f?.ml_shipping_revenue),net=cents(f?.ml_report_net),mpNet=cents(f?.mp_report_net);
 const balanced=provenance&&gross!==null&&fee!==null&&shipping!==null&&shippingRevenue!==null&&net!==null&&gross+shippingRevenue-fee-shipping===net;
 const compatible=balanced&&(!links.length||(allocated&&reportedGross===gross&&reportedNet===mpNet));
 if(!compatible)pending.push('channel_fee_breakdown');
 if(balanced&&mpNet!==net)pending.push('report_net_divergence');
 if(balanced&&internal!==gross)pending.push('report_gross_basis');
 return {
  settlement:allocated?{id:link!.id,settlementId:link!.settlement_id,gross:money(reportedGross)!,deductions:money(lf)!,net:money(reportedNet)!,grossMatchesOrder:internal===reportedGross}:null,
  // Do not add report deductions or report shipping to FIN-F17/B4.
  documentary:compatible?{gross:money(gross)!,saleFee:money(fee)!,shippingFee:money(shipping)!,shippingRevenue:money(shippingRevenue)!,net:money(net)!,paymentReportNet:money(mpNet),netDivergence:mpNet===null?null:(net!-mpNet)/100,sourceHashes:[doc.source_sales_sha256,doc.source_payments_sha256],grossMatchesOrder:internal===gross}:null,
  b5Subtotal:compatible?money(fee):null,
  // Only compare like-for-like gross bases, never a declared net as cash.
  comparisonEligible:!!(allocated&&internal===reportedGross&&(!balanced||mpNet===net)),
  pending:[...new Set(pending)],
 };
}
