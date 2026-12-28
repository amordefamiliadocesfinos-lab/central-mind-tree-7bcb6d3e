import assert from 'node:assert/strict';
import {buildManagementJourney,summarizeJourney} from './shopeeManagementJourney.ts';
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
