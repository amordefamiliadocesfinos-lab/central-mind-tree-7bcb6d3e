// FIN-RC01: read-only coverage of new sales, not a receivable or cash ledger.
import {isCanonicalOrderChannel,ORDER_CHANNEL_LABEL,salesChannelFamily,type CanonicalOrderChannel} from '../salesChannels.ts';
import type {ChannelReceipt,ChannelRow,ChannelShop} from './multichannelReceivables.ts';

export const COVERAGE_FIRST_FULL_DAY='2026-12-20';
export type CoverageOrder={id:string;channel:string;channel_account_id:string|null;internal_order_number:string|null;order_number:string|null;created_at:string;status:string;operational_status:string|null;deleted_at:string|null};
export type OtherReceipt={id:string;order_id:string;lifecycle_status:string};
export type CoverageState='covered'|'review'|'preserved'|'missing';
export type CoverageRow={orderId:string;number:string;date:string;origin:string;originLabel:string;family:string;shopId:string|null;shopName:string;state:CoverageState;reason:string};
export const coverageStart=(today:string)=>{
 const rolling=new Date(Date.parse(today+'T00:00:00Z')-29*86400000).toISOString().slice(0,10);
 return rolling>COVERAGE_FIRST_FULL_DAY?rolling:COVERAGE_FIRST_FULL_DAY;
};
const localDate=(iso:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(iso));
export const inCoverage=(o:CoverageOrder,start:string,today:string)=>{
 if(o.deleted_at||['cancelado','cancelled','devolvido','refunded'].includes(o.status)||o.operational_status==='cancelled'||!Number.isFinite(Date.parse(o.created_at)))return false;
 const date=localDate(o.created_at);return date>=start&&date<=today;
};
export function buildOrderCoverage(orders:CoverageOrder[],receipts:ChannelReceipt[],projected:ChannelRow[],otherReceipts:OtherReceipt[],alternativeOrders:Set<string>,shops:ChannelShop[],start:string,today:string){
 const byOrder=new Map<string,ChannelReceipt[]>(),otherByOrder=new Map<string,OtherReceipt[]>(),byReceipt=new Map(projected.map(r=>[r.id,r])),shopMap=new Map(shops.map(s=>[s.id,s]));
 for(const e of receipts)byOrder.set(e.order_id,[...(byOrder.get(e.order_id)??[]),e]);
 for(const e of otherReceipts)otherByOrder.set(e.order_id,[...(otherByOrder.get(e.order_id)??[]),e]);
 const found=new Map<string,CoverageRow>();
 for(const o of orders){
  if(!inCoverage(o,start,today)||found.has(o.id))continue;
  const canonical=isCanonicalOrderChannel(o.channel),origin=canonical?o.channel as CanonicalOrderChannel:o.channel;
  const direct=byOrder.get(o.id)??[],other=otherByOrder.get(o.id)??[];
  let state:CoverageState,reason:string;
  if(!canonical){state='review';reason='Origem comercial ainda não formalizada';}
  else if(direct.length){
   const visible=direct.every(e=>{const row=byReceipt.get(e.id);return !!row&&row.channel===origin&&row.shopId===o.channel_account_id&&row.state!=='review';});
   state=visible?'covered':'review';reason=visible?'Recebível ativo identificado na jornada':'Recebível ativo exige revisão de identidade ou evidência';
  }else if(other.some(e=>e.lifecycle_status==='active')){
   state='review';reason='Recebível ativo fora da projeção; atualizar e conferir';
  }else if(other.length||alternativeOrders.has(o.id)){
   state='preserved';reason='Já existe registro inativo ou vínculo alternativo; não recriar';
  }else {state='missing';reason='Sem recebível diretamente identificado; conferir origem antes de registrar';}
  found.set(o.id,{orderId:o.id,number:o.internal_order_number??o.order_number??o.id,date:localDate(o.created_at),origin,originLabel:canonical?ORDER_CHANNEL_LABEL[o.channel as CanonicalOrderChannel]:o.channel||'Não informada',family:canonical?salesChannelFamily(o.channel as CanonicalOrderChannel):'unknown',shopId:o.channel_account_id,shopName:o.channel_account_id?shopMap.get(o.channel_account_id)?.name??'Conta não identificada':'Sem conta vinculada',state,reason});
 }
 return [...found.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.number.localeCompare(b.number));
}
export const summarizeCoverage=(rows:CoverageRow[])=>({total:rows.length,covered:rows.filter(r=>r.state==='covered').length,review:rows.filter(r=>r.state==='review').length,preserved:rows.filter(r=>r.state==='preserved').length,missing:rows.filter(r=>r.state==='missing').length});
