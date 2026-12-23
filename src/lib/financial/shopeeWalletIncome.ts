// Wallet observations are official transactions, not declared payout membership.
import type {SelectedWalletWithdrawal} from '../../components/financial/ShopeeWalletLookup';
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

// Reconstruct a full sweep from balance transitions, not merely equal daily sums.
// It is an inference, never a provider-declared payout/order relation.
export function proposeWalletComposition(selected:SelectedWalletWithdrawal,shop:string):WalletCompositionProposal {
 const fail=(reason:string):WalletCompositionProposal=>({status:'needs_review',reason,orders:[],eligibleForBankWrite:false});
 // Reuse identity/range validation; no dependency on a daily sum.
 const {observation,withdrawal,created,completed,code}=selected;
 if(observation.status!=='wallet_observed_readonly'||observation.eligibleForBankWrite!==false||
    observation.channelAccountId!==shop||created<observation.from||completed>observation.to||
    !observation.withdrawals.includes(withdrawal)||withdrawal.withdrawalId!==code||
    withdrawal.status!=='observed_completed'||!withdrawal.createdAt||!withdrawal.completedAt||
    localDay(withdrawal.createdAt)!==created||localDay(withdrawal.completedAt)!==completed||
    !Number.isSafeInteger(withdrawal.amountCents)||Number(withdrawal.amountCents)<=0)
  return fail('Saque ou loja incompatível.');
 const amount=Number(withdrawal.amountCents),when=Date.parse(withdrawal.createdAt);
 const events=observation.transactions;
 const creation=events.filter(e=>e.kind==='withdrawal_created'&&e.withdrawalId===code);
 if(creation.length!==1||creation[0].status!=='COMPLETED'||!creation[0].transactionId||
    creation[0].amountCents!==-amount||creation[0].balanceCents!==0||
    Date.parse(creation[0].createdAt)!==when)
  return fail('Saldo pós-saque ou evento de criação não demonstrado; requer revisão.');
 const start=creation[0];
 if(!start.walletType)return fail('Tipo de carteira não identificado no evento de criação.');
 if(events.some(e=>e!==start&&Date.parse(e.createdAt)===when))return fail('Há eventos no mesmo instante da criação; ordem indeterminada.');
 const previous=events.filter(e=>Date.parse(e.createdAt)<when)
  .sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
 const found:WalletCompositionProposal['orders']=[],seen=new Set<string>([start.transactionId!]),ids=new Set<string>();
 let expected=amount,lastTime=when;
 for(const e of previous){
  if(expected===0)break;
  const time=Date.parse(e.createdAt);
  if(time===lastTime||previous.some(other=>other!==e&&Date.parse(other.createdAt)===time))
    return fail('Há eventos no mesmo instante; sequência não determinável.');
  lastTime=time;
  if(e.kind!=='order_income'||e.status!=='COMPLETED'||!e.orderSn||
    !e.transactionId||seen.has(e.transactionId)||ids.has(e.orderSn)||
    !Number.isSafeInteger(e.amountCents)||e.amountCents<=0||e.amountCents>expected||
    e.balanceCents!==expected||e.walletType!==start.walletType)
   return fail('Eventos mistos, identificadores ou saldos não permitem reconstituir a composição.');
  seen.add(e.transactionId);ids.add(e.orderSn);
  found.push({orderSn:e.orderSn,releaseDay:localDay(e.createdAt),amountCents:e.amountCents});
  expected-=e.amountCents;
 }
 if(expected!==0)return fail('Histórico anterior insuficiente: amplie o início da consulta, se possível, até 15 dias.');
 return {status:'balance_chain_candidate',reason:'Sequência de créditos e saldos compatível com esvaziamento da carteira. Não é vínculo oficial por código de saque.',orders:found.reverse(),eligibleForBankWrite:false};
}
