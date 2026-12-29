import assert from 'node:assert/strict';
import {buildManagementJourney,summarizeJourney,summarizeWalletWithdrawals} from './shopeeManagementJourney.ts';
const row={id:'entry1',orderId:'order1',orderSn:'ORDER-A',shopId:'shop-a',shopName:'Loja A',dueDate:'2027-01-11',registered:10000,open:0,paid:8000,predictionLinked:true};
const row2={...row,id:'entry2',orderId:'order2',orderSn:'ORDER-A',shopId:'shop-b',shopName:'Loja B',open:5000,paid:0,predictionLinked:false};
const wallet={status:'available',observation:{channelAccountId:'shop-a',transactions:[{transactionId:'1',orderSn:'ORDER-A',kind:'order_income',status:'COMPLETED',amountCents:8000,createdAt:'2026-12-22T12:00:00Z'},{transactionId:'2',orderSn:'OTHER',kind:'order_income',status:'COMPLETED',amountCents:8000,createdAt:'2026-12-22T15:00:00Z'}]}};
const link={id:'link1',order_id:'order1',net_value:'80.00',settlement:{id:'settle',channel_account_id:'shop-a',marketplace:'Shopee',status:'conciliado',settlement_date:'2026-12-22',net_value:'80.00'}};
const movement={id:'move1',entry_id:'entry1',account_id:'bank',value:'80.00',movement_date:'2026-12-22',import_hash:'a'.repeat(64),import_source:'extrato_arquivo',imported_at:'2026-12-22T12:00:00Z',account:{type:'banco'}};
let j=buildManagementJourney([row,row2],{'shop-a':wallet},[link],[movement],'2026-12-23');assert.equal(j[0].action,'closed');assert.equal(j[0].walletIncome,8000);assert.equal(j[1].walletIncome,null);assert.equal(j[1].action,'monitor');assert.equal(j[1].economicState,'pending');assert.equal(summarizeJourney(j).wallet.value,8000);assert.equal(summarizeJourney(j).bank.count,1);
j=buildManagementJourney([row],{'shop-a':wallet},[{...link,settlement:{...link.settlement,channel_account_id:'shop-b'}}],[movement],'2026-12-23');assert.equal(j[0].payoutState,'review');assert.equal(j[0].action,'review');
j=buildManagementJourney([row],{'shop-a':wallet},[link],[movement,{...movement,id:'dup'}],'2026-12-23');assert.equal(j[0].bankState,'review');assert.equal(j[0].bankAmount,null);
j=buildManagementJourney([row2],{},null,null,'2027-01-12');assert.equal(j[0].action,'monitor');assert.equal(j[0].overdueDays,1);assert.equal(summarizeJourney(j).bank.value,null);
console.log('PASS: exact order/shop identity, independent evidence, duplicate import rejection, missing data and overdue.');

// Economia ou atraso não substituem ação financeira; crédito é comparado pelo lançamento bancário.
for(const available of [true,false]){
 const [r]=buildManagementJourney([{...row,predictionLinked:false}],{},[link],[{...movement,movement_date:'2027-01-10',imported_at:'2027-01-15T12:00:00Z'}],'2027-01-15',available);
 assert.equal(r.action,'closed');assert.equal(r.economicState,available?'pending':'unavailable');assert.equal(r.bankTimingDays,-1);
 assert.equal(summarizeJourney([r]).timing.early,1);
}
for(const [date,expected] of [['2027-01-11',0],['2027-01-13',2]]){
 const [r]=buildManagementJourney([row],{},[link],[{...movement,movement_date:date}],'2027-01-15');assert.equal(r.bankTimingDays,expected);
}
const overdue=buildManagementJourney([{...row,open:2000,predictionLinked:false}],{},[link],[],'2027-01-15')[0];
assert.equal(overdue.action,'bank');assert.equal(overdue.overdueDays,4);assert.equal(overdue.bankTimingDays,null);assert.equal(overdue.economicState,'pending');
assert.deepEqual(summarizeJourney([overdue]).actions,{economic:1,overdue:1,review:0,payout:0,bank:1});
const noCredit=buildManagementJourney([row],{},[link],null,'2027-01-15')[0];assert.equal(noCredit.bankTimingDays,null);assert.equal(noCredit.action,'bank');
console.log('PASS: financial and economic priorities independent; timing uses only complete documented bank credit and recorded due date.');

// Independent shop-wide wallet totals: no reuse of completed/created event amount or due-date cohort.
const w=(id,status,amountCents,createdAt,completedAt)=>({withdrawalId:id,status,amountCents,createdAt,completedAt,bankDestinationVerified:false,membershipVerified:false});
const from='2026-12-14',to='2026-12-28',start='2026-12-23T13:15:00Z',end='2026-12-24T12:09:00Z';
const withdrawalObservation={status:'wallet_observed_readonly',channelAccountId:'shop-a',from,to,observedAt:end,eligibleForBankWrite:false,transactions:[{},{}],withdrawals:[
 w('1','observed_completed',177365,start,end),w('2','observed_created',33718,start,null),w('3','needs_review',null,null,end),w('4','cancelled',500,start,end)]};
assert.deepEqual(summarizeWalletWithdrawals(withdrawalObservation,'shop-a',from,to),{events:2,codes:4,completed:1,completedCents:177365,created:1,createdCents:33718,review:1,cancelled:1});
assert.equal(summarizeWalletWithdrawals(withdrawalObservation,'other',from,to),null);
assert.equal(summarizeWalletWithdrawals({...withdrawalObservation,withdrawals:[...withdrawalObservation.withdrawals,withdrawalObservation.withdrawals[0]]},'shop-a',from,to),null);
console.log('PASS: shop-wide payouts, independently classified, exact scope and duplicate rejection.');

const rateioMovement={...movement,import_hash:null,import_source:'fin_rc01_existing_payout_allocation',imported_at:null};
const allocation={groupId:'g',shopId:row.shopId,payout:'12345678',sourceMovementId:'original',bankDate:'2026-12-22',account:'Bank',creditCents:15000,residualCents:7000,allocatedCents:8000,state:'documented',orders:[{orderId:row.orderId,receiptId:row.id,movementId:rateioMovement.id,orderSn:row.orderSn,forecastCents:10000,netCents:8000}]};
let one=buildManagementJourney([row],{},[link],[rateioMovement],'2026-12-23',true,[allocation])[0];
assert.equal(one.action,'closed');assert.equal(one.bankAllocated,true);assert.equal(one.originalForecastCents,10000);assert.equal(one.bankAmount,8000);
assert.equal(buildManagementJourney([row],{},[link],[rateioMovement],'2026-12-23',true,null)[0].bankState,'review');
assert.equal(buildManagementJourney([row],{},[link],[rateioMovement],'2026-12-23',true,[{...allocation,state:'review'}])[0].bankState,'review');
assert.equal(buildManagementJourney([row],{},[link],[rateioMovement],'2026-12-23',true,[{...allocation,shopId:'other'}])[0].bankState,'review');
console.log('PASS: documented existing-credit allocation, preserved original forecast, no fabricated bank evidence.');


const persisted=buildManagementJourney([row],{},[{...link,net_value:'80.0000000000000000',settlement:{...link.settlement,net_value:'80.0000000000000000'}}],[{...rateioMovement,value:'80.0000000000000000'}],'2026-12-23',true,[allocation])[0];
assert.equal(persisted.action,'closed');assert.equal(persisted.bankAmount,8000);
const fractional=buildManagementJourney([row],{},[{...link,net_value:'80.0000000000000001'}],[rateioMovement],'2026-12-23',true,[allocation])[0];
assert.equal(fractional.bankState,'review');
console.log('PASS: exact PostgreSQL numeric readback of allocated credit, fractional cents remain rejected.');
