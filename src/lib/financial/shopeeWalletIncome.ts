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

// Reconstruct the statement of a full withdrawal, using actual balance transitions.
// Inferred attribution only: cannot assert provider-declared membership or authorize writes.
export function proposeWalletComposition(selected:SelectedWalletWithdrawal,shop:string):WalletCompositionProposal {
 const fail=(reason:string):WalletCompositionProposal=>({status:'needs_review',reason,orders:[],eligibleForBankWrite:false});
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
  return fail('O saque não demonstrou esvaziamento integral da carteira.');
 const start=creation[0];
 if(!start.walletType)return fail('Tipo de carteira não identificado no evento de criação.');
 // Ignore only another explicitly identified wallet; an unidentified wallet is not assumed separate.
 const same=events.filter(e=>!e.walletType||e.walletType===start.walletType);
 const seen=new Set<string>();
 for(const e of same){
  if(e.transactionId){if(seen.has(e.transactionId))return fail('Identidade de evento repetida na carteira.');seen.add(e.transactionId);}
 }
 // Shopee 201 debits the balance at creation; 202 confirms the earlier
 // withdrawal. A completed lifecycle may retain the original creation status,
 // and completion may repeat the amount or report zero. Neither is a new debit.
 // Require the unique paired creation and the same wallet; when the marker has
 // no wallet type, its own matching creation supplies that identity.
 const earlierCompletion=(e:WalletEvent)=>{
  if(e.kind!=='withdrawal_completed'||!e.withdrawalId||e.withdrawalId===code||
    !e.transactionId||e.status!=='COMPLETED'||!Number.isSafeInteger(e.amountCents))return false;
  const prior=observation.withdrawals.filter(w=>w.withdrawalId===e.withdrawalId&&w.status==='observed_completed');
  const creates=events.filter(x=>x.kind==='withdrawal_created'&&x.withdrawalId===e.withdrawalId);
  if(prior.length!==1||creates.length!==1)return false;
  const c=creates[0],w=prior[0];
  return c.walletType===start.walletType&&(!e.walletType||e.walletType===c.walletType)&&
    !!c.transactionId&&c.transactionId!==e.transactionId&&Number.isSafeInteger(c.amountCents)&&c.amountCents<0&&
    Date.parse(c.createdAt)<Date.parse(e.createdAt)&&w.createdAt===c.createdAt&&w.completedAt===e.createdAt&&
    w.amountCents===-c.amountCents&&(e.amountCents===0||Math.abs(e.amountCents)===w.amountCents)&&
    !events.some(x=>x.withdrawalId===e.withdrawalId&&x.kind==='withdrawal_cancelled');
 };
 const delta=(e:WalletEvent):number|null=>{
  if(!e.transactionId||e.status!=='COMPLETED'||!Number.isSafeInteger(e.amountCents)||
    !Number.isSafeInteger(e.balanceCents)||e.balanceCents!<0)return null;
  if(earlierCompletion(e))return 0;
  if(e.walletType!==start.walletType)return null;
  if(e.kind==='order_income'&&e.orderSn&&e.amountCents>0)return e.amountCents;
  if(e.kind==='order_charge'&&e.orderSn&&e.amountCents<0)return e.amountCents;
  return null;
 };
 // No invented ordering among equal timestamps. The balance must uniquely
 // identify the predecessor. A tie with two possible predecessors is an exception.
 const groups=new Map<number,WalletEvent[]>();
 for(const e of same){
  if(e===start)continue;
  const time=Date.parse(e.createdAt);
  if(!Number.isFinite(time))return fail('Data de transação inválida.');
  if(time>when)continue;
  const list=groups.get(time)??[];list.push(e);groups.set(time,list);
 }
 const byOrder=new Map<string,{orderSn:string;releaseDay:string;amountCents:number}>();
 let expected=amount,neutral=0,charges=0;
 for(const [time,list] of [...groups].sort((a,b)=>b[0]-a[0])){
  if(expected===0)break;
  // At withdrawal creation, the relative order is not known if more activity
  // occurred in that same second. Never infer a before/after split here.
  if(time===when)return fail('Há eventos no mesmo instante da criação; sequência indeterminada.');
  // A paired lifecycle marker lacking a balance is not a monetary movement.
  // It does not supply a guessed balance: the adjacent actual movements must
  // still independently close the exact balance chain and reach zero.
  const remaining=list.filter(e=>{if(e.balanceCents===null&&earlierCompletion(e)){neutral++;return false;}return true;});
  while(remaining.length){
   if(expected===0){
    // Events before the zero boundary at the same instant cannot be allocated.
    if(remaining.length)return fail('Limite de saldo zero no mesmo instante de outros eventos.');
    break;
   }
   if(remaining.some(e=>delta(e)===null)){
    const issue=remaining.find(e=>delta(e)===null)!;
    if(issue.kind==='withdrawal_completed')return fail('Conclusão de saque anterior não comprovada na sequência ('+localDay(issue.createdAt)+'; código '+(issue.withdrawalId??'ausente')+'; status '+issue.status+'; valor R$ '+(issue.amountCents/100).toFixed(2)+'; saldo '+(issue.balanceCents===null?'ausente':(issue.balanceCents/100).toFixed(2))+').');
    return fail('Evento sem composição atribuível: '+issue.kind+' ('+localDay(issue.createdAt)+').');
   }
   const matching=remaining.filter(e=>e.balanceCents===expected);
   // Multiple neutral records at the same balance can only be safely skipped
   // if no balance-changing records compete for that position.
   if(matching.length===0)return fail('Saldo incompatível na sequência de '+localDay(remaining[0].createdAt)+'.');
   if(matching.length>1&&matching.some(e=>delta(e)!==0))return fail('Eventos simultâneos com mais de uma sequência possível.');
   const e=matching[0],d=delta(e)!;
   const before=expected-d;
   if(!Number.isSafeInteger(before)||before<0)return fail('Transição de saldo inválida.');
   remaining.splice(remaining.indexOf(e),1);
   if(d===0){neutral++;continue;}
   const o=byOrder.get(e.orderSn!)??{orderSn:e.orderSn!,releaseDay:localDay(e.createdAt),amountCents:0};
   o.amountCents+=d;
   if(!Number.isSafeInteger(o.amountCents))return fail('Valor por pedido fora da precisão suportada.');
   if(e.kind==='order_charge')charges++;
   if(localDay(e.createdAt)<o.releaseDay)o.releaseDay=localDay(e.createdAt);
   byOrder.set(o.orderSn,o);expected=before;
  }
 }
 if(expected!==0)return fail('Histórico anterior insuficiente: saldo inicial desta sequência não demonstrado.');
 const orders=[...byOrder.values()].sort((a,b)=>a.releaseDay.localeCompare(b.releaseDay)||a.orderSn.localeCompare(b.orderSn));
 if(orders.some(o=>o.amountCents<0))return fail('Há débitos de pedidos sem renda suficiente nesta sequência; não distribuir a diferença a outros pedidos.');
 const positive=orders.filter(o=>o.amountCents>0),sum=positive.reduce((n,o)=>n+o.amountCents,0);
 if(!Number.isSafeInteger(sum)||sum!==amount||!positive.length)return fail('Composição líquida por pedido não fecha com o saque.');
 return {status:'balance_chain_candidate',reason:'Sequência líquida fecha integralmente com o saque'+(charges?' · '+charges+' débito(s) de pedido considerados':'')+(neutral?' · '+neutral+' conclusão(ões) sem efeito adicional no saldo':'')+'. Atribuição candidata, não vínculo declarado pela Shopee.',orders:positive,eligibleForBankWrite:false};
}
