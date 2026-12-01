import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCash,projectCashResilience} from './cashProjection.ts';
import {cashDecision,cashRecommendations} from './cashDecision.ts';
const today='2026-11-28';
const accounts=[{id:'cash',type:'caixa',current_balance:100,is_active:true}];
const entries=[
 {id:'p1',type:'pagar',value:20,value_paid:5,due_date:'2026-11-27'},
 {id:'p2',type:'pagar',value:5,value_paid:0,due_date:today},
 {id:'p3',type:'pagar',value:30,value_paid:0,due_date:'2026-12-05'},
 {id:'p4',type:'pagar',value:10,value_paid:0,due_date:'2026-12-06'},
 {id:'r1',type:'receber',value:70,value_paid:0,due_date:'2026-11-27'},
 {id:'r2',type:'receber',value:100,value_paid:0,due_date:'2026-12-07'},
];
test('capacity uses lowest daily balance rather than final balance; reserve is explicit',()=>{
 const p=projectCash(accounts,entries,today,30);
 assert.equal(p.closing,140);assert.equal(p.minimum,40);
 assert.equal(cashDecision(p,'').capacity,null);
 assert.deepEqual(cashDecision(p,'10,00').capacity,{reserve:10,available:30,reserveGap:0,firstBreach:null});
 assert.deepEqual(cashDecision(p,'50').capacity,{reserve:50,available:0,reserveGap:10,firstBreach:'2026-12-06'});
});
test('alerts distinguish overdue, today and next seven days without duplication',()=>{
 const a=cashDecision(projectCash(accounts,entries,today,30),'').alerts;
 assert.equal(a.overduePayables,15);assert.equal(a.todayPayables,5);
 assert.equal(a.upcomingPayables,30);assert.equal(a.upcomingCount,1);
 assert.equal(a.overdueReceivables,70);assert.equal(a.overdueReceiptCount,1);
});
test('opening deficit prevents capacity even if future receipts recover',()=>{
 const p=projectCash([{...accounts[0],current_balance:-10}],[{id:'r',type:'receber',value:100,value_paid:0,due_date:'2026-11-29'}],today,30);
 const d=cashDecision(p,'0');
 assert.equal(d.capacity?.available,0);assert.equal(d.capacity?.firstBreach,today);
 assert.equal(d.alerts.peakFundingGap,10);assert.equal(d.alerts.firstShortfall,today);
});
test('no visible cash account and invalid reserve do not produce capacity; subcent not rounded upward',()=>{
 const p=projectCash([{...accounts[0],current_balance:'1.009'}],[],today,30);
 assert.equal(cashDecision(p,'0').capacity?.available,1);
 const exact=projectCash([{...accounts[0],current_balance:'1.13'}],[],today,30);
 assert.equal(cashDecision(exact,'1.13').capacity?.reserveGap,0);
 assert.equal(cashDecision(exact,'0').capacity?.available,1.13);
 for(const v of ['-1','1.001','NaN','1e3'])assert.throws(()=>cashDecision(p,v));
 assert.throws(()=>cashDecision(projectCash([],[],today,30),'0'));
});

test('recommendations are deterministic, prioritized and based on existing alert evidence',()=>{
 const d=cashDecision(projectCash(accounts,entries,today,30),'50');
 const rec=cashRecommendations(d);
 assert.deepEqual(rec,cashRecommendations(d));
 assert.deepEqual(rec.map(r=>r.id),['reserve','overdue-payables','today-payables','overdue-receivables','upcoming-payables']);
 assert.equal(rec[0].evidence.amount,10);
 assert.equal(rec[0].evidence.date,'2026-12-06');
 assert.equal(rec.find(r=>r.id==='overdue-receivables')?.evidence.amount,70);
 assert.equal(rec.find(r=>r.id==='upcoming-payables')?.evidence.count,1);
 assert.ok(rec.every(r=>r.source&&r.uncertainty));
});
test('deficit is prioritized; no investment recommendation without coverage',()=>{
 const d=cashDecision(projectCash([{...accounts[0],current_balance:-10}],[],today,30),'0');
 const rec=cashRecommendations(d);
 assert.equal(rec[0].id,'shortfall');
 assert.equal(rec[0].evidence.amount,10);
 assert.ok(!rec.some(r=>r.id==='simulate-investment'));
});
test('no reserve does not imply investment capacity; a positive limit only prompts simulation',()=>{
 const p=projectCash(accounts,[],today,30);
 assert.deepEqual(cashRecommendations(cashDecision(p,'')).map(r=>r.id),['define-reserve']);
 const rec=cashRecommendations(cashDecision(p,'20'));
 assert.deepEqual(rec.map(r=>r.id),['simulate-investment']);
 assert.equal(rec[0].evidence.amount,80);
 assert.match(rec[0].uncertainty,/Não comprova/);
 assert.deepEqual(cashRecommendations(cashDecision(p,'100')),[]);
});

test('resilience preserves all payments, excludes receipts, and compares the same reserve across horizons',()=>{
 const plans=projectCashResilience(accounts,entries,today);
 assert.deepEqual(plans.map(p=>p.horizon),[30,60,90]);
 for(const p of plans){
  assert.equal(p.base.opening,p.stress.opening);
  assert.equal(p.base.outgoing,p.stress.outgoing);
  assert.equal(p.stress.incoming,0);assert.equal(p.stress.closing,40);
  assert.equal(p.base.closing,140);assert.equal(p.stress.minimum,40);
  assert.equal(cashDecision(p.stress,'50').capacity?.reserveGap,10);
 }
 assert.equal(plans[0].base.overdueReceivables,70);
 assert.equal(entries.length,6);
});
test('receipt stress exposes downside not visible in punctual base and does not conceal invalid sources',()=>{
 const rows=[{id:'r',type:'receber',value:100,value_paid:0,due_date:today},{id:'p',type:'pagar',value:150,value_paid:0,due_date:today}];
 const result=projectCashResilience(accounts,rows,today)[0];
 assert.equal(result.base.minimum,50);assert.equal(result.stress.minimum,-50);
 assert.equal(result.stress.peakFundingGap,50);
 assert.equal(cashDecision(result.base,'20').capacity?.available,30);
 assert.equal(cashDecision(result.stress,'20').capacity?.available,0);
 assert.equal(cashDecision(result.stress,'20').capacity?.reserveGap,70);
 assert.throws(()=>projectCashResilience(accounts,[{...rows[0],value:-100}],today));
});
