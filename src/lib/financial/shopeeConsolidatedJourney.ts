// FIN-RC01-E2: read-only consolidation of independent sources.
// Due-date cohort, wallet events and bank posting window are intentionally separate.
import type {JourneyRow} from './shopeeManagementJourney';
import type {WalletObservation,WalletEvent} from './shopeeWalletScreen';
import type {ShopBankSummary} from './shopeeShopBankCredits';
import type {AllocationGroup} from './readShopeePayoutAllocations';
import {buildLiquidCalendar} from './shopeeLiquidCalendar.ts';
import type {EscrowForecastRecord} from './shopeeEscrowForecast';
import {summarizeWalletWithdrawals} from './shopeeManagementJourney.ts';

const sum=(xs:number[])=>{const n=xs.reduce((a,b)=>a+b,0);if(!Number.isSafeInteger(n))throw Error('Total fora da precisão suportada.');return n;};
const metric=(xs:number[])=>({count:xs.length,cents:xs.length?sum(xs):null});
export function summarizeDueJourney(rows:JourneyRow[],records:Record<string,EscrowForecastRecord>){
 const open=rows.filter(r=>r.open>0),closed=rows.filter(r=>r.action==='closed'&&r.bankAmount!==null);
 const releases=rows.filter(r=>r.walletState==='observed'&&r.walletIncome!==null&&r.walletDebit!==null);
 const liquid=buildLiquidCalendar(rows,records).total;
 return {orders:rows.length,open:sum(open.map(r=>r.open)),openCount:open.length,liquid:liquid.net,liquidCovered:liquid.covered,liquidMissing:liquid.missing,liquidPartial:liquid.review,
  released:metric(releases.map(r=>r.walletIncome!-r.walletDebit!)),
  reconciled:metric(closed.map(r=>r.bankAmount!)),review:rows.filter(r=>r.action==='review').length};
}

type Balance={cents:number;at:string;walletType:string};
export function observedWalletBalance(wallet:WalletObservation,shop:string,from:string,to:string):{balance:Balance|null;reason:string}{
 const fail=(reason:string)=>({balance:null,reason});
 if(!summarizeWalletWithdrawals(wallet,shop,from,to))return fail('Fonte ou período incompatível.');
 const events=wallet.transactions;
 if(!events.length)return fail('Nenhum saldo observado na janela.');
 const ids=new Set<string>(),types=new Set<string>();
 for(const e of events){
  if(!e.transactionId||ids.has(e.transactionId)||!Number.isFinite(Date.parse(e.createdAt)))return fail('Identidade ou data de evento a revisar.');
  ids.add(e.transactionId);if(e.walletType)types.add(e.walletType);
 }
 if(types.size!==1)return fail('Carteira não identificada de forma única.');
 const type=[...types][0];
 // A completion is only ignored when the corresponding debit and exact lifecycle are known.
 const neutral=(e:WalletEvent)=>{
  if(e.kind!=='withdrawal_completed'||e.status!=='COMPLETED'||!e.withdrawalId)return false;
  const w=wallet.withdrawals.filter(w=>w.withdrawalId===e.withdrawalId&&w.status==='observed_completed');
  const c=events.filter(x=>x.kind==='withdrawal_created'&&x.withdrawalId===e.withdrawalId);
  return w.length===1&&c.length===1&&c[0].walletType===type&&(!e.walletType||e.walletType===type)&&
   c[0].status==='COMPLETED'&&c[0].createdAt===w[0].createdAt&&e.createdAt===w[0].completedAt&&Date.parse(c[0].createdAt)<Date.parse(e.createdAt)&&
   w[0].amountCents!==null&&w[0].amountCents>0&&c[0].amountCents===-w[0].amountCents&&(e.amountCents===0||Math.abs(e.amountCents)===w[0].amountCents);
 };
 const monetary=events.filter(e=>!neutral(e));
 if(!monetary.length)return fail('Nenhum evento monetário identificado.');
 const lastTime=Math.max(...monetary.map(e=>Date.parse(e.createdAt)));
 const last=monetary.filter(e=>Date.parse(e.createdAt)===lastTime);
 if(last.length!==1)return fail('Eventos simultâneos: saldo final indeterminado.');
 const e=last[0];
 const known=(e.kind==='order_income'&&!!e.orderSn&&e.amountCents>0)||(e.kind==='order_charge'&&!!e.orderSn&&e.amountCents<0)||(e.kind==='withdrawal_created'&&!!e.withdrawalId&&e.amountCents<0);
 if(!known||e.status!=='COMPLETED'||e.walletType!==type||e.balanceCents===null||!Number.isSafeInteger(e.balanceCents)||e.balanceCents<0)return fail('Último evento não demonstra um saldo monetário válido.');
 if(!Number.isSafeInteger(e.amountCents)||!Number.isSafeInteger(e.balanceCents-e.amountCents)||e.balanceCents-e.amountCents<0)return fail('Transição de saldo incompatível.');
 return {balance:{cents:e.balanceCents,at:e.createdAt,walletType:type},reason:'Saldo informado no último evento; não é uma consulta de saldo disponível para saque.'};
}

export function summarizeBankJourney(bank:ShopBankSummary|null|undefined,groups:AllocationGroup[]|null,shop:string,from:string,to:string){
 if(!bank||groups===null)return null;
 const selected=groups.filter(g=>g.shopId===shop&&g.bankDate>=from&&g.bankDate<=to);
 const used=new Set(selected.map(g=>g.sourceMovementId));
 const valid=selected.filter(g=>g.state==='documented'&&selected.filter(x=>x.groupId===g.groupId||x.sourceMovementId===g.sourceMovementId||x.payout===g.payout).length===1&&
  g.creditCents===g.allocatedCents+g.residualCents&&g.orders.reduce((n,o)=>n+o.netCents,0)===g.allocatedCents);
 // A persisted group owns its original credit; don't count a remaining source movement twice.
 const standalone=bank.credits.filter(c=>!used.has(c.id));
 const residual=sum([...standalone.map(c=>c.cents),...valid.map(g=>g.residualCents)]);
 const reconciled=sum(valid.map(g=>g.allocatedCents));
 return {registered:sum([residual,reconciled]),residual,reconciled,credits:standalone.length+valid.length,orders:sum(valid.map(g=>g.orders.length)),review:bank.review+selected.length-valid.length};
}
