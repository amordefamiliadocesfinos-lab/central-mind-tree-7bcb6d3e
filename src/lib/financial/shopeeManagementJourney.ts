// Gerencial: fatos independentes e cobertura; nunca autoriza baixa.
import {storedMoneyCents as moneyCents} from './manualMoney.ts';
import type {ForecastRow} from './shopeeReceivablesPanorama';
import type {WalletObservation} from './shopeeWalletScreen';
import type {AllocationGroup} from './readShopeePayoutAllocations';
export type JourneyLink={id:string;order_id:string;net_value:string|number;settlement:{id:string;channel_account_id:string|null;marketplace:string;status:string;settlement_date:string;net_value:string|number}|null};
export type JourneyMovement={id:string;entry_id:string;account_id:string|null;value:string|number;movement_date:string;import_hash:string|null;import_source:string|null;imported_at:string|null;account:{type:string}|null};
export type ShopWalletResult={status:'available';observation:WalletObservation}|{status:'unavailable';reason?:string};
export type JourneyRow=ForecastRow&{
 walletState:'unavailable'|'no_observation'|'observed'|'review';
 walletIncome:number|null;walletDebit:number|null;walletDate:string|null;
 payoutState:'unavailable'|'not_linked'|'linked'|'review';payoutAmount:number|null;payoutDate:string|null;
 bankState:'unavailable'|'not_linked'|'documented'|'review';bankAmount:number|null;bankDate:string|null;
 action:'review'|'payout'|'bank'|'monitor'|'closed';
 economicState:'linked'|'pending'|'unavailable';
 overdueDays:number|null; bankTimingDays:number|null;originalForecastCents?:number;bankAllocated?:boolean;
};
const datetime=(d:string)=>Number.isFinite(Date.parse(d));
const dayValid=(d:string)=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&datetime(d)&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const daysBetween=(from:string,to:string)=>dayValid(from)&&dayValid(to)?(Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000:null;
const safe=(v:number)=>Number.isSafeInteger(v);
const maxDate=(rows:string[])=>rows.sort().at(-1)??null;
export function buildManagementJourney(rows:ForecastRow[],wallets:Record<string,ShopWalletResult>,links:JourneyLink[]|null,movements:JourneyMovement[]|null,today:string,economicAvailable=true,allocations:AllocationGroup[]|null=null):JourneyRow[]{
 const linkByOrder=new Map<string,JourneyLink[]>(),movementById=new Map<string,JourneyMovement[]>(),hashCount=new Map<string,number>(),moveIds=new Map<string,number>();
 for(const l of links??[])linkByOrder.set(l.order_id,[...(linkByOrder.get(l.order_id)??[]),l]);
 for(const m of movements??[]){movementById.set(m.entry_id,[...(movementById.get(m.entry_id)??[]),m]);if(m.import_hash)hashCount.set(m.import_hash,(hashCount.get(m.import_hash)??0)+1);moveIds.set(m.id,(moveIds.get(m.id)??0)+1);}
 return rows.map(row=>{
  const w=wallets[row.shopId];let walletState:JourneyRow['walletState']='unavailable',walletIncome:number|null=null,walletDebit:number|null=null,walletDate:string|null=null;
  if(w?.status==='available'&&w.observation.channelAccountId===row.shopId){
   walletState='no_observation';
   const es=w.observation.transactions.filter(e=>e.orderSn===row.orderSn&&(e.kind==='order_income'||e.kind==='order_charge')&&e.status==='COMPLETED');
   if(es.length){
    const ids=new Set<string>();let pos=0,neg=0,valid=true;
    for(const e of es){
     if(!e.transactionId||ids.has(e.transactionId)||!safe(e.amountCents)||!datetime(e.createdAt)||
        (e.kind==='order_income'&&e.amountCents<=0)||(e.kind==='order_charge'&&e.amountCents>=0)){valid=false;break;}
     ids.add(e.transactionId);if(e.kind==='order_income')pos+=e.amountCents;else neg+=-e.amountCents;
     if(!safe(pos)||!safe(neg)){valid=false;break;}
    }
    if(valid){walletState='observed';walletIncome=pos;walletDebit=neg;walletDate=maxDate(es.map(e=>e.createdAt));}
    else walletState='review';
   }
  }
  let payoutState:JourneyRow['payoutState']=links===null?'unavailable':'not_linked',payoutAmount:number|null=null,payoutDate:string|null=null;
  const ls=linkByOrder.get(row.orderId)??[];
  if(ls.length){
   const l=ls[0],s=l.settlement,net=moneyCents(l.net_value),total=s?moneyCents(s.net_value):null;
   if(ls.length===1&&s?.channel_account_id===row.shopId&&s.marketplace.toLowerCase()==='shopee'&&s.status==='conciliado'&&net!==null&&net>0&&total!==null&&net<=total&&dayValid(s.settlement_date)){
    payoutState='linked';payoutAmount=net;payoutDate=s.settlement_date;
   }else payoutState='review';
  }
  let bankState:JourneyRow['bankState']=movements===null?'unavailable':'not_linked',bankAmount:number|null=null,bankDate:string|null=null;
  const ms=(movementById.get(row.id)??[]).filter(m=>m.import_source==='extrato_arquivo'||m.import_hash!==null);
  if(ms.length){
   const amounts=ms.map(m=>moneyCents(m.value));
   const valid=ms.every((m,i)=>m.account?.type==='banco'&&!!m.account_id&&m.import_source==='extrato_arquivo'&&!!m.import_hash&&/^[0-9a-f]{64}$/.test(m.import_hash)&&hashCount.get(m.import_hash)===1&&moveIds.get(m.id)===1&&!!m.imported_at&&datetime(m.imported_at)&&dayValid(m.movement_date)&&amounts[i]!==null&&(amounts[i]??0)>0);
   const total=amounts.reduce<number>((n,c)=>n+(c??0),0);
   if(valid&&safe(total)&&total<=row.paid){bankState='documented';bankAmount=total;bankDate=maxDate(ms.map(m=>m.movement_date));}
   else bankState='review';
  }
  let originalForecastCents:number|undefined,bankAllocated=false;
  const allocationParts=(allocations??[]).flatMap(g=>g.orders.filter(o=>o.orderId===row.orderId).map(o=>({g,o})));
  const allocatedMovements=(movementById.get(row.id)??[]).filter(m=>m.import_source==='fin_rc01_existing_payout_allocation');
  if(allocationParts.length||allocatedMovements.length){
   const a=allocationParts[0],m=allocatedMovements[0];
   if(allocationParts.length===1&&allocatedMovements.length===1&&bankState==='not_linked'&&a.g.state==='documented'&&a.g.shopId===row.shopId&&a.o.receiptId===row.id&&
   a.o.movementId===m.id&&a.o.netCents===moneyCents(m.value)&&m.movement_date===a.g.bankDate&&m.account?.type==='banco'&&row.paid===a.o.netCents&&row.open===0&&payoutAmount===a.o.netCents){
    bankState='documented';bankAmount=a.o.netCents;bankDate=a.g.bankDate;bankAllocated=true;originalForecastCents=a.o.forecastCents;
   }else bankState='review';
  }
  let action:JourneyRow['action']='monitor';
  if([walletState,payoutState,bankState].includes('review'))action='review';
  else if(row.open===0&&payoutState==='linked'&&bankState==='documented'&&bankAmount===row.paid&&bankAmount===payoutAmount)action='closed';
  else if(payoutState==='linked'&&(bankState!=='documented'||bankAmount!==payoutAmount))action='bank';
  else if(walletState==='observed'&&(walletIncome??0)>0&&payoutState==='not_linked')action='payout';
  const elapsed=daysBetween(row.dueDate,today);
  const overdueDays=row.open>0&&elapsed!==null&&elapsed>0?elapsed:null;
  // Compare the final documented bank posting, never the Wallet or import timestamp.
  const bankTimingDays=action==='closed'&&bankDate&&bankDate<=today?daysBetween(row.dueDate,bankDate):null;
  const economicState:JourneyRow['economicState']=!economicAvailable?'unavailable':row.predictionLinked?'linked':'pending';
  return {...row,walletState,walletIncome,walletDebit,walletDate,payoutState,payoutAmount,payoutDate,bankState,bankAmount,bankDate,action,economicState,overdueDays,bankTimingDays,...(bankAllocated?{bankAllocated,originalForecastCents}:{})};
 });
}
export function summarizeJourney(rows:JourneyRow[]){
 const sum=(nums:number[])=>{const v=nums.reduce((a,b)=>a+b,0);if(!safe(v))throw Error('Total fora da precisão suportada.');return v;};
 const metric=(values:(number|null)[])=>{const known=values.filter((v):v is number=>v!==null);return {count:known.length,value:known.length?sum(known):null};};
 return {orders:rows.length,registered:sum(rows.map(r=>r.registered)),open:sum(rows.map(r=>r.open)),
  wallet:metric(rows.map(r=>r.walletIncome)),walletDebit:metric(rows.map(r=>r.walletDebit)),payout:metric(rows.map(r=>r.payoutAmount)),bank:metric(rows.map(r=>r.bankAmount)),
  timing:{early:rows.filter(r=>r.bankTimingDays!==null&&r.bankTimingDays<0).length,onDate:rows.filter(r=>r.bankTimingDays===0).length,late:rows.filter(r=>r.bankTimingDays!==null&&r.bankTimingDays>0).length,count:rows.filter(r=>r.bankTimingDays!==null).length},
  actions:{economic:rows.filter(r=>r.economicState==='pending').length,overdue:rows.filter(r=>r.overdueDays!==null).length,review:rows.filter(r=>r.action==='review').length,payout:rows.filter(r=>r.action==='payout').length,bank:rows.filter(r=>r.action==='bank').length},economicLinked:rows.filter(r=>r.predictionLinked).length};
}

/** Shop-wide observations for the exact wallet window, not the order/due-date cohort. */
export function summarizeWalletWithdrawals(wallet:WalletObservation,shopId:string,from:string,to:string){
 if(wallet.status!=='wallet_observed_readonly'||wallet.channelAccountId!==shopId||wallet.from!==from||wallet.to!==to||wallet.eligibleForBankWrite!==false)return null;
 const seen=new Set<string>();let completed=0,completedCents=0,created=0,createdCents=0,review=0,cancelled=0;
 for(const w of wallet.withdrawals){
  if(!w.withdrawalId||seen.has(w.withdrawalId))return null;
  seen.add(w.withdrawalId);
  const validAmount=w.amountCents!==null&&safe(w.amountCents)&&w.amountCents>0;
  const validCreation=!!w.createdAt&&datetime(w.createdAt);
  if(w.status==='observed_completed'&&validAmount&&validCreation&&w.completedAt&&datetime(w.completedAt)&&Date.parse(w.completedAt)>=Date.parse(w.createdAt!)){completed++;completedCents+=w.amountCents!;}
  else if(w.status==='observed_created'&&validAmount&&validCreation&&!w.completedAt){created++;createdCents+=w.amountCents!;}
  else if(w.status==='cancelled')cancelled++;
  else review++;
 }
 if(!safe(completedCents)||!safe(createdCents))return null;
 return {events:wallet.transactions.length,codes:seen.size,completed,completedCents,created,createdCents,review,cancelled};
}

