import test from 'node:test';import assert from 'node:assert/strict';import {strategicPosition} from './strategicPosition.ts';
test('excludes card and inactive balances, does not offset overpayment against other debt',()=>{const p=strategicPosition([{id:'a',type:'banco',current_balance:100,is_active:true},{id:'b',type:'cartao',current_balance:500,is_active:true},{id:'c',type:'caixa',current_balance:900,is_active:false}],[{id:'x',type:'pagar',value:80,value_paid:30,due_date:'2026-11-28'},{id:'y',type:'pagar',value:10,value_paid:20,due_date:'2026-11-28'},{id:'z',type:'receber',value:200,value_paid:0,due_date:'2026-12-01'}],'2026-11-28');assert.equal(p.cash,100);assert.equal(p.card,500);assert.equal(p.payable,50);assert.equal(p.receivable,200);assert.equal(p.coverage,2);assert.equal(p.afterDue,50);});
test('no due obligation is not an infinite liquidity ratio',()=>assert.equal(strategicPosition([],[],'2026-11-28').coverage,null));
test('partial position preserves negative bank balance and does not add card balances as debt',()=>{const accounts=[{id:'a',type:'banco',current_balance:100,is_active:true},{id:'b',type:'banco',current_balance:-25,is_active:true},{id:'c',type:'cartao',current_balance:-500,is_active:true}];const entries=[{id:'x',type:'pagar',value:80,value_paid:30,due_date:'2026-11-27'},{id:'y',type:'pagar',value:20,value_paid:0,due_date:'2026-11-28'},{id:'z',type:'pagar',value:40,value_paid:0,due_date:'2026-12-01'},{id:'r',type:'receber',value:200,value_paid:0,due_date:'2026-12-01'}];const p=strategicPosition(accounts,entries,'2026-11-28');assert.equal(p.positiveCash,100);assert.equal(p.negativeCash,25);assert.equal(p.identifiedResources,300);assert.equal(p.partialNet,165);assert.equal(p.payable,110);assert.equal(p.overduePayable,50);assert.equal(p.todayPayable,20);assert.equal(p.futurePayable,40);assert.equal(p.card,-500);assert.equal(p.commitment,110/300);});
test('no resources means undefined commitment',()=>assert.equal(strategicPosition([],[],'2026-11-28').commitment,null));

test('maturity buckets count positive outstanding obligations on both sides without offsetting overpayments',()=>{
 const p=strategicPosition([{id:'a',name:'Caixa Principal',type:'caixa',current_balance:'100.001',is_active:true},{id:'b',type:'cartao',current_balance:'-5.00',is_active:true}],[
 {id:'p1',type:'pagar',value:'20.003',value_paid:'10.001',due_date:'2026-11-27'},
 {id:'p2',type:'pagar',value:'5',value_paid:'0',due_date:'2026-11-28'},
 {id:'p3',type:'pagar',value:'9',value_paid:'10',due_date:'2026-12-01'},
 {id:'r1',type:'receber',value:'0.3',value_paid:'0.1',due_date:'2026-11-27'},
 {id:'r2',type:'receber',value:'0.1',value_paid:'0',due_date:'2026-11-27'},
 {id:'r3',type:'receber',value:'30',value_paid:'5',due_date:'2026-12-01'}],'2026-11-28');
 assert.deepEqual(p.aging.pagar,{overdue:{count:1,value:10.002},today:{count:1,value:5},future:{count:0,value:0}});
 assert.deepEqual(p.aging.receber,{overdue:{count:2,value:0.3},today:{count:0,value:0},future:{count:1,value:25}});
 assert.equal(p.payable,15.002);assert.equal(p.receivable,25.3);
 assert.equal(p.accountDetails[0].name,'Caixa Principal');assert.equal(p.cashAccountCount,1);
 assert.equal(p.cash,100.001);assert.equal(p.card,-5);
});
test('unavailable cash accounts are not confirmed zero liquidity; null money fails closed',()=>{
 const p=strategicPosition([{id:'c',type:'cartao',current_balance:50,is_active:true}],[{id:'p',type:'pagar',value:10,value_paid:0,due_date:'2026-11-28'}],'2026-11-28');
 assert.equal(p.cashAccountCount,0);assert.equal(p.coverage,null);
 assert.throws(()=>strategicPosition([],[{id:'p',type:'pagar',value:null as unknown as number,value_paid:0,due_date:'2026-11-28'}],'2026-11-28'));
});

test('supplier credit removes payable from open principal without altering cash balance',()=>{const p=strategicPosition([{id:'a',type:'banco',current_balance:100,is_active:true}],[{id:'ivoti',type:'pagar',value:'1471.60',value_paid:'962.20',value_supplier_credit:'509.40',due_date:'2026-12-08'}],'2026-12-09');assert.equal(p.cash,100);assert.equal(p.payable,0);});

test('historical settlement is not a payable or cash outflow',()=>{const p=strategicPosition([{id:'b',type:'banco',current_balance:6344.95,is_active:true}],[{id:'historical',type:'pagar',value:1626.95,value_paid:0,value_historical_settlement:1626.95,due_date:'2026-10-30'}],'2026-12-14');assert.equal(p.payable,0);assert.equal(p.overduePayable,0);assert.equal(p.cash,6344.95);});
