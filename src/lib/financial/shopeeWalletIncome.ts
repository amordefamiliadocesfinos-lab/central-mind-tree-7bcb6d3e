// Wallet observations are official transactions, not declared payout membership.
import type {SelectedWalletWithdrawal,WalletEvent} from './shopeeWalletScreen';
const localDay=(iso:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(iso));

export function walletIncomeForWithdrawal(selected:SelectedWalletWithdrawal,shop:string){
 const {observation,withdrawal,created,completed,code}=selected;
 if(observation.status!=='wallet_observed_readonly'||observation.eligibleForBankWrite!==false||
  observation.channelAccountId!==shop||created<observation.from||completed>observation.to||
  withdrawal.withdrawalId!==code||withdrawal.status!=='observed_completed'||!withdrawal.createdAt||!withdrawal.completedAt||
  localDay(withdrawal.createdAt)!==created||localDay(withdrawal.completedAt)!==completed||
  !Number.isSafeInteger(withdrawal.amountCents)||Number(withdrawal.amountCents)<=0||
  !observation.withdrawals.includes(withdrawal))throw Error('Saque incompatível com a carteira consultada.');
 const orders=new Map<string,{orderSn:string;releaseDay:string;amountCents:number}>(),seen=new Set<string>();
 const creation=Date.parse(withdrawal.createdAt);
 let totalCents=0,afterCreationCount=0;
 for(const event of observation.transactions){
  if(event.kind!=='order_income'||event.status!=='COMPLETED'||event.amountCents<=0||localDay(event.createdAt)!==created)continue;
  if(!event.transactionId||seen.has(event.transactionId)||!event.orderSn||!Number.isSafeInteger(event.amountCents))
   throw Error('Identidade de renda da carteira incompleta ou duplicada. Use o relatório oficial.');
  seen.add(event.transactionId);
  const prior=orders.get(event.orderSn)?.amountCents??0;
  const next=prior+event.amountCents;
  totalCents+=event.amountCents;
  if(!Number.isSafeInteger(next)||!Number.isSafeInteger(totalCents))throw Error('Total fora da precisão suportada.');
  orders.set(event.orderSn,{orderSn:event.orderSn,releaseDay:created,amountCents:next});
  if(Date.parse(event.createdAt)>creation)afterCreationCount++;
 }
 return {orders:[...orders.values()],totalCents,afterCreationCount};
}

export type WalletCompositionProposal={
 status:'balance_chain_candidate'|'needs_review';
 reason:string;
 orders:{orderSn:string;releaseDay:string;amountCents:number}[];
 eligibleForBankWrite:false;
};

import {proposeWalletComposition as sharedComposition} from '../../../services/integration-hub/src/shopee-wallet-composition.mjs';
export function proposeWalletComposition(selected:SelectedWalletWithdrawal,shop:string):WalletCompositionProposal {return sharedComposition(selected,shop) as WalletCompositionProposal;}
