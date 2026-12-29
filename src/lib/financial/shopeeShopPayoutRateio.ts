// Automatic review of all completed withdrawals using the same wallet and bank reads.
// Never turns a candidate into a bank settlement or a duplicate financial movement.
import type {WalletObservation} from './shopeeWalletScreen';
import type {ShopBankCredit} from './shopeeShopBankCredits';
import {proposeWalletComposition} from './shopeeWalletIncome.ts';
const day=(v:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(v));
export function buildShopPayoutRateio(observation:WalletObservation,shop:string,credits:ShopBankCredit[],from:string,to:string){
 if(observation.status!=='wallet_observed_readonly'||observation.eligibleForBankWrite!==false||observation.channelAccountId!==shop||observation.from!==from||observation.to!==to)return null;
 const valid=observation.withdrawals.filter(w=>w.status==='observed_completed'&&w.createdAt&&w.completedAt&&Number.isSafeInteger(w.amountCents)&&w.amountCents!>0);
 if(new Set(valid.map(w=>w.withdrawalId)).size!==valid.length||new Set(credits.map(c=>c.id)).size!==credits.length)return null;
 const rows=valid.map(w=>{
  const created=day(w.createdAt!),completed=day(w.completedAt!),cents=w.amountCents!;
  const bank=credits.filter(c=>c.cents===cents&&c.date>=created&&c.date<=completed);
  const proposal=proposeWalletComposition({code:w.withdrawalId,created,completed,amount:(cents/100).toFixed(2),observation,withdrawal:w},shop);
  return {code:w.withdrawalId,created,completed,cents,bank,proposal};
 });
 const countCredit=new Map<string,number>(),countOrder=new Map<string,number>();
 for(const r of rows){
  for(const c of r.bank)countCredit.set(c.id,(countCredit.get(c.id)??0)+1);
  for(const o of r.proposal.orders)countOrder.set(o.orderSn,(countOrder.get(o.orderSn)??0)+1);
 }
 return rows.map(r=>{
  // A pending or incomplete withdrawal with the same amount and possible date
  // is also a competing explanation of a credit; don't choose between them.
  const competing=(c:ShopBankCredit)=>observation.withdrawals.some(w=>w.status!=='observed_completed'&&w.status!=='cancelled'&&w.amountCents===c.cents&&(!w.createdAt||day(w.createdAt)<=c.date)&&(!w.completedAt||day(w.completedAt)>=c.date));
  const bankState=r.bank.length===0?'not_observed':r.bank.length===1&&countCredit.get(r.bank[0].id)===1&&!competing(r.bank[0])?'candidate':'ambiguous';
  const credit=bankState==='candidate'?r.bank[0]:null;
  const repeated=r.proposal.orders.filter(o=>(countOrder.get(o.orderSn)??0)>1).map(o=>o.orderSn);
  const readyForReview=!!credit&&r.proposal.status==='balance_chain_candidate'&&!repeated.length;
  return {code:r.code,created:r.created,completed:r.completed,cents:r.cents,credit,bankState,proposal:r.proposal,repeated,readyForReview,eligibleForBankWrite:false as const};
 });
}
