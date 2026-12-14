import {financialOriginLinks} from './originLinks.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCash} from './cashProjection.ts';
const today='2026-11-28';
const account={id:'a',type:'caixa',current_balance:100,is_active:true};
const entry=(id:string,type:string,value:number|string,paid:number|string,due_date:string)=>({id,type,value,value_paid:paid,due_date});
test('opening excludes cards and inactive accounts; overdue debt today, overdue receivable separate',()=>{
 const p=projectCash([account,{...account,id:'b',type:'cartao',current_balance:999},{...account,id:'c',is_active:false,current_balance:800}],[entry('d','pagar',150,20,'2026-11-27'),entry('r','receber',90,10,'2026-11-26'),entry('f','receber',60,0,'2026-11-30')],today,30);
 assert.equal(p.opening,100);assert.equal(p.days[0].balance,-30);assert.equal(p.overduePayables,130);assert.equal(p.overdueReceivables,80);assert.equal(p.overdueReceiptEvents[0].amount,80);assert.equal(p.firstShortfall,today);assert.equal(p.peakFundingGap,30);assert.equal(p.closing,30);
});
test('partial and paid obligations, inclusive boundary and exact source precision',()=>{
 const p=projectCash([{...account,current_balance:'0.1'}],[entry('a','receber','0.201','0.001','2026-12-28'),entry('b','pagar','0.003',0,'2026-12-28'),entry('c','pagar',5,5,today),entry('d','pagar',40,0,'2026-12-29')],today,30);
 assert.equal(p.end,'2026-12-28');assert.equal(p.days.length,31);assert.equal(p.closing,0.297);assert.equal(p.beyondOutgoing,40);assert.equal(p.days[0].events.length,0);
});
test('opening deficit, future recovery, daily net and no invented cash',()=>{
 const p=projectCash([{...account,current_balance:-10}],[entry('r','receber',20,0,'2026-11-29')],today,60);
 assert.equal(p.peakFundingGap,10);assert.equal(p.firstShortfall,today);assert.equal(p.closing,10);
 assert.equal(projectCash([],[],today,90).cashAccountCount,0);
});
test('duplicate entries, invalid money and impossible dates fail closed',()=>{
 const e=entry('x','pagar',3,0,today);
 assert.throws(()=>projectCash([account],[e,e],today,30));
 assert.throws(()=>projectCash([account],[{...e,due_date:'2026-02-30'}],today,30));
 assert.throws(()=>projectCash([account],[{...e,value:-1}],today,30));
});

test('agenda event references recover the exact original obligation even when overdue payment shifts to today',()=>{
 const rows=[{...entry('p','pagar',100,20,'2026-11-26'),purchase_order_id:'purchase'},
 {...entry('r','receber',120,0,'2026-11-27'),order_id:'sale'},
 {...entry('x','pagar',40,0,'2026-11-30')}];
 const p=projectCash([account],rows,today,30);
 const byId=new Map(rows.map(row=>[row.id,row]));
 assert.equal(p.days[0].events[0].originalDue,'2026-11-26');
 assert.equal(financialOriginLinks(byId.get(p.days[0].events[0].id)??{})[0].to,'/operacoes?tab=purchases&purchaseId=purchase');
 assert.equal(financialOriginLinks(byId.get(p.overdueReceiptEvents[0].id)??{})[0].to,'/operacoes?tab=orders&orderId=sale');
 assert.deepEqual(financialOriginLinks(byId.get('x')??{}),[]);
 assert.equal(p.overduePayables,80);assert.equal(p.overdueReceivables,120);
});

test('projection distinguishes account linkage without excluding open obligations or including overdue receipts',()=>{
 const accounts=[account,{...account,id:'card',type:'cartao',current_balance:999},{...account,id:'inactive',is_active:false}];
 const rows=[{...entry('p1','pagar','10.003','0.001',today),account_id:null},{...entry('p2','pagar',2,0,today),account_id:'inactive'},{...entry('p3','pagar',3,0,today),account_id:'card'},{...entry('r1','receber',4,0,today),account_id:'a'},entry('r2','receber',8,0,'2026-11-27'),entry('p4','pagar',20,0,'2027-02-01')];
 const p=projectCash(accounts,rows,today,30);
 assert.equal(p.outgoing,15.002);assert.equal(p.incoming,4);assert.equal(p.overdueReceivables,8);assert.equal(p.beyondOutgoing,20);
 assert.deepEqual(p.accountCoverage,[{direction:'pagar',kind:'unassigned',count:1,value:10.002},{direction:'pagar',kind:'unavailable',count:1,value:2},{direction:'pagar',kind:'card',count:1,value:3},{direction:'receber',kind:'cash',count:1,value:4}]);
});

test('fully compensated supplier credit does not forecast a fictitious payment',()=>{const p=projectCash([account],[{...entry('ivoti','pagar','1471.60','962.20','2026-11-27'),value_supplier_credit:'509.40'}],today,30);assert.equal(p.overduePayables,0);assert.equal(p.closing,100);});

test('historical purchase settlement does not forecast a second payment',()=>{const p=projectCash([account],[{...entry('historical','pagar',528.88,0,'2026-11-17'),value_historical_settlement:528.88}],today,30);assert.equal(p.overduePayables,0);assert.equal(p.outgoing,0);assert.equal(p.closing,100);});
