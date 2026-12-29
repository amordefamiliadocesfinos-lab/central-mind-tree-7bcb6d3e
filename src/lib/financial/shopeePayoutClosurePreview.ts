// FIN-RC01-D: net settlement preparation, without creating or changing cash.
import type {buildShopPayoutRateio} from './shopeeShopPayoutRateio';
import {payoutOrderKey,resolvePayoutOrder,type PayoutOrderStatus} from './shopeePayoutOrderStatus.ts';
import {selectEscrowObservation,type EscrowForecastRecord} from './shopeeEscrowForecast.ts';
type RateioRow=NonNullable<ReturnType<typeof buildShopPayoutRateio>>[number];
export type ClosureOrder={orderId:string;receiptId:string;orderSn:string;internalNumber:string|null;forecast:number;net:number;operationalStatus:string|null;receiptSource:string|null;state:'consult'|'review'|'consistent';reason:string;escrow:number|null;grossBasis:number|null;difference:number;creditId:string;bankDate:string;payout:string;shopId:string};
export function closureInputs(shopId:string,rateio:RateioRow[],statuses:Record<string,PayoutOrderStatus>){
 return rateio.filter(r=>r.readyForReview&&r.credit&&r.credit.cents===r.cents).flatMap(r=>r.proposal.orders.flatMap(o=>{
  const state=resolvePayoutOrder(statuses[payoutOrderKey(shopId,o.orderSn)],o.amountCents);
  if(!['open','open_difference'].includes(state.state)||!state.orderId||!state.receiptId||state.open===null)return [];
  return [{shopId,payout:r.code,credit:r.credit!,orderId:state.orderId,receiptId:state.receiptId,orderSn:o.orderSn,internalNumber:state.internalNumber,forecast:state.open,net:o.amountCents,operationalStatus:state.operationalStatus??null,receiptSource:state.receiptSource??null}];
 }));
}
export function previewExistingPayoutClosure(shopId:string,rateio:RateioRow[],statuses:Record<string,PayoutOrderStatus>,escrowRecords:Record<string,EscrowForecastRecord>){
 const inputs=closureInputs(shopId,rateio,statuses);
 const counts=new Map<string,number>();
 for(const i of inputs)counts.set(i.receiptId,(counts.get(i.receiptId)??0)+1);
 const orders:ClosureOrder[]=inputs.map(i=>{
  const o=selectEscrowObservation(i.orderId,escrowRecords);
  const base={orderId:i.orderId,receiptId:i.receiptId,orderSn:i.orderSn,internalNumber:i.internalNumber,forecast:i.forecast,net:i.net,operationalStatus:i.operationalStatus,receiptSource:i.receiptSource,escrow:o?.platformEscrowCents??null,grossBasis:o?.commercialGrossCents??null,difference:i.forecast-i.net,creditId:i.credit.id,bankDate:i.credit.date,payout:i.payout,shopId:i.shopId};
  if(counts.get(i.receiptId)!==1||i.receiptSource!=='fin_rc01_c_shopee_new_order')return {...base,state:'review',reason:'Recebível fora da jornada nova ou repetido; não alterar histórico.'};
  if(!o)return {...base,state:escrowRecords[i.orderId]?'review':'consult',reason:escrowRecords[i.orderId]?'Escrow oficial indisponível.':'Consultando líquido oficial…'};
  if(o.commercialGrossCents!==i.forecast)return {...base,state:'review',reason:'Base registrada difere da base vinculada ao escrow.'};
  if(o.platformEscrowCents!==i.net)return {...base,state:'review',reason:'Líquido oficial difere do valor atribuído ao saque.'};
  return {...base,state:'consistent',reason:'Previsão, escrow e líquido do rateio compatíveis para proposta de baixa; não é baixa registrada.'};
 });
 const groups=rateio.filter(r=>r.readyForReview&&r.credit).flatMap(r=>{
  const items=orders.filter(o=>o.payout===r.code);
  if(!items.length)return [];
  const proposed=items.filter(o=>o.state==='consistent').reduce((n,o)=>n+o.net,0);
  const remaining=r.cents-proposed;
  if(!Number.isSafeInteger(remaining)||remaining<0)throw Error('Proposta excede o crédito existente.');
  return [{payout:r.code,creditId:r.credit!.id,bankAccount:r.credit!.account,bankDate:r.credit!.date,creditCents:r.cents,proposed,remaining,items,eligibleForBankWrite:false as const}];
 });
 return groups;
}
