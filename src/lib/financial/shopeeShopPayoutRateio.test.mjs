import assert from 'node:assert/strict';
import {proposeWalletComposition} from './shopeeWalletIncome.ts';
import {buildShopPayoutRateio} from './shopeeShopPayoutRateio.ts';

const shop='shop-a',from='2026-12-14',to='2026-12-28';
const at=(day,time='12:00:00')=>'2026-12-'+day+'T'+time+'Z';
const event=(id,kind,amountCents,balanceCents,createdAt,extra={})=>({transactionId:id,kind,amountCents,balanceCents,createdAt,orderSn:null,withdrawalId:null,status:'COMPLETED',walletType:'local',...extra});
const w=(id,amount,createdAt,completedAt)=>({withdrawalId:id,status:'observed_completed',createdAt,completedAt,amountCents:amount,bankDestinationVerified:false,membershipVerified:false});
const prior=w('10000001',300,at('18'),at('21','13:00:00')),target=w('10000002',1000,at('23'),at('24'));
const e1=event('a','order_income',500,500,at('20'),{orderSn:'ORDER-A'}),n=event('b','withdrawal_completed',300,500,prior.completedAt,{withdrawalId:prior.withdrawalId}),e2=event('c','order_income',200,700,at('22'),{orderSn:'ORDER-A'}),e3=event('d','order_charge',-100,600,at('22','12:30:00'),{orderSn:'ORDER-A'}),e4=event('e','order_income',400,1000,at('23','10:00:00'),{orderSn:'ORDER-B'}),start=event('f','withdrawal_created',-1000,0,target.createdAt,{withdrawalId:target.withdrawalId}),priorStart=event('p','withdrawal_created',-300,0,prior.createdAt,{withdrawalId:prior.withdrawalId}),end=event('g','withdrawal_completed',1000,1000,target.completedAt,{withdrawalId:target.withdrawalId});
const other=event('other','other',900,900,at('22','15:00:00'),{walletType:'different'});
const base=[priorStart,e1,n,e2,e3,other,e4,start,end];
function obs(events=base,withdrawals=[prior,target]){return {status:'wallet_observed_readonly',channelAccountId:shop,from,to,observedAt:at('28'),transactions:events,withdrawals,eligibleForBankWrite:false}}
function proposal(events=base,withdrawals=[prior,target]){let observation=obs(events,withdrawals);return proposeWalletComposition({code:target.withdrawalId,created:'2026-12-23',completed:'2026-12-24',amount:'10.00',observation,withdrawal:target},shop)}
const p=proposal();assert.equal(p.status,'balance_chain_candidate');assert.deepEqual(p.orders.map(o=>[o.orderSn,o.amountCents]),[['ORDER-A',600],['ORDER-B',400]]);assert.equal(p.eligibleForBankWrite,false);
assert.equal(proposal(base.map(x=>x===n?{...x,balanceCents:499}:x)).status,'needs_review');
assert.equal(proposal(base.filter(x=>x!==priorStart)).status,'needs_review');
// Completion is lifecycle-only; its paired creation is the debit even if
// the earlier creation still reports pending, or completion reports zero.
const lifecycleOnly=base.map(x=>x===priorStart?{...x,status:'PENDING'}:x===n?{...x,amountCents:0,walletType:null}:x);
assert.equal(proposal(lifecycleOnly).status,'balance_chain_candidate');
assert.deepEqual(proposal(lifecycleOnly).orders,p.orders);
const missingMarkerBalance=lifecycleOnly.map(x=>x.transactionId===n.transactionId?{...x,balanceCents:null}:x);
assert.equal(proposal(missingMarkerBalance).status,'balance_chain_candidate');
assert.equal(proposal(missingMarkerBalance.filter(x=>x!==e1)).status,'needs_review');
assert.equal(proposal(lifecycleOnly.map(x=>x.transactionId===n.transactionId?{...x,amountCents:301}:x)).status,'needs_review');
assert.equal(proposal(lifecycleOnly.map(x=>x.transactionId===n.transactionId?{...x,status:'PENDING'}:x)).status,'needs_review');
assert.equal(proposal(lifecycleOnly,[{...prior,completedAt:at('22')},target]).status,'needs_review');
assert.equal(proposal(base.map(x=>x===other?{...x,walletType:null}:x)).status,'needs_review');
assert.equal(proposal(base.map(x=>x===e3?{...x,orderSn:'ORDER-C'}:x)).status,'needs_review');
assert.equal(proposal(base.filter(x=>x!==e1)).status,'needs_review');
assert.equal(proposal(base.map(x=>x===start?{...x,balanceCents:100}:x)).status,'needs_review');
assert.equal(proposal([...base,{...e1}]).status,'needs_review');
assert.equal(proposal([...base,event('unknown','other',50,1000,at('23','11:00:00'))]).status,'needs_review');
console.log('PASS: full-sweep balance chain with same-order credits/debits, proven neutral completion and isolated wallet; ambiguous evidence stays blocked.');

const sameSecond=base.map(x=>x===e3?{...x,createdAt:e2.createdAt}:x);
assert.equal(proposal(sameSecond).status,'balance_chain_candidate');
assert.equal(proposal([...sameSecond,event('competing','order_income',100,600,e2.createdAt,{orderSn:'ORDER-X'})]).status,'needs_review');
assert.equal(proposal([...base,event('same','order_income',100,100,start.createdAt,{orderSn:'ORDER-X'})]).status,'needs_review');
const credit={id:'bank-credit',date:'2026-12-23',account:'Conta',cents:1000};
let review=buildShopPayoutRateio(obs(),shop,[credit],from,to).find(r=>r.code===target.withdrawalId);
assert.equal(review.readyForReview,true);assert.equal(review.credit.id,credit.id);assert.equal(review.eligibleForBankWrite,false);
review=buildShopPayoutRateio(obs(),shop,[credit,{...credit,id:'another'}],from,to).find(r=>r.code===target.withdrawalId);assert.equal(review.bankState,'ambiguous');assert.equal(review.readyForReview,false);
review=buildShopPayoutRateio(obs(base,[prior,target,{...target,withdrawalId:'pending',status:'observed_created',completedAt:null}]),shop,[credit],from,to).find(r=>r.code===target.withdrawalId);assert.equal(review.bankState,'ambiguous');
assert.equal(buildShopPayoutRateio(obs(),'other-shop',[credit],from,to),null);
console.log('PASS: exact bank candidate, no reuse/ambiguity, timestamp ordering, correct shop and read-only.');
