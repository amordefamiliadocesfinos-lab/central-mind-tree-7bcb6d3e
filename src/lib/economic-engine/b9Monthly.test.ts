import {test} from 'node:test';
import assert from 'node:assert/strict';
import {capitalPosition,monthlyCapital,normalizeCapitalPolicy,allocateCapital,type CapitalSummary,type CapitalDay} from './b9Monthly.ts';
import {calculateB9CapitalCost} from './b9.ts';
const summary:CapitalSummary={stockPurchase:'20000',stockEstimate:'5000',stockPositions:5,stockRegistered:10,sealedPositions:2,purchasePositions:3,estimatePositions:2,missingPositions:0,receivables:'10000',receivableCount:2,suppliers:'15000',supplierCount:2,receivableReview:0,supplierReview:0,receivableReviewValue:'0',supplierReviewValue:'0'};
const period={start:'2026-12-01',end:'2027-01-01'};
const policy={driver:'commercial_revenue' as const,monthlyRatePercent:1,operatingReserve:1000};
const day=(n:number,s=summary):CapitalDay=>({date:'2026-12-'+String(n).padStart(2,'0'),observedAt:'2026-12-'+String(n).padStart(2,'0')+'T20:00:00Z',summary:s});
test('net operating capital includes only explicit reserve; no artificial negative cost',()=>{
 assert.equal(capitalPosition(summary,100000).net,2100000);
 const negative={...summary,suppliers:'50000'};
 assert.equal(capitalPosition(negative).net,-1500000);
 const r=monthlyCapital(Array.from({length:31},(_,i)=>day(i+1,negative)),policy,period,'2027-01-01');
 assert.equal(r.monthlyCost,0);
 assert.equal(calculateB9CapitalCost({capitalBaseValue:21000,monthlyRatePct:1}),210);
});
test('observed day mean, open month and missing positions remain provisional',()=>{
 const part=monthlyCapital([day(1),day(2,{...summary,receivables:'12000'})],policy,period,'2026-12-02');
 assert.equal(part.average,2200000);assert.equal(part.indicative,22000);assert.equal(part.monthlyCost,null);
 const days=Array.from({length:31},(_,i)=>day(i+1));
 assert.equal(monthlyCapital(days,policy,period,'2027-01-01').monthlyCost,21000);
 assert.equal(monthlyCapital(days.slice(0,30),policy,period,'2027-01-01').monthlyCost,null);
 assert.equal(monthlyCapital(days,null,period,'2027-01-01').monthlyCost,null);
 assert.equal(monthlyCapital(days.map(d=>({...d,summary:{...d.summary,missingPositions:1,stockPositions:6}})),policy,period,'2027-01-01').monthlyCost,null);
 assert.equal(monthlyCapital(days.map(d=>({...d,summary:{...d.summary,supplierReview:1}})),policy,period,'2027-01-01').monthlyCost,null);
 assert.throws(()=>monthlyCapital([day(1),day(1)],policy,period,'2026-12-02'));
 assert.throws(()=>monthlyCapital([day(3)],policy,period,'2026-12-02'));
 assert.equal(normalizeCapitalPolicy({...policy,monthlyRatePercent:NaN}),null);
 assert.ok(normalizeCapitalPolicy({...policy,monthlyRatePercent:null,operatingReserve:null}));
});
test('allocation preserves cents and does not move incomplete order shares',()=>{
 const o=(id:string,revenueCents:number|null)=>({id,reference:id,channel:'shopee',account:'a',revenueCents,source:'test'});
 const r=allocateCapital(101,[o('a',100),o('b',200)]);
 assert.equal(r.allocated,101);assert.deepEqual(r.rows.map(x=>x.amountCents),[34,67]);
 assert.equal(allocateCapital(101,[o('a',100),o('b',null)]).allocated,null);
});

test('manufacturing estimate is a subset of estimates, not duplicated capital',()=>{
 const withProduction={...summary,productionPositions:1,stockProductionEstimate:'1200'};
 assert.equal(capitalPosition(withProduction).stock,capitalPosition(summary).stock);
 assert.equal(capitalPosition(withProduction).net,capitalPosition(summary).net);
 assert.throws(()=>capitalPosition({...withProduction,productionPositions:3}));
 assert.throws(()=>capitalPosition({...withProduction,stockProductionEstimate:'6000'}));
 assert.throws(()=>capitalPosition({...withProduction,stockProductionEstimate:'-1'}));
 assert.equal(monthlyCapital([day(1),day(2,withProduction)],policy,period,'2026-12-02').observedDays,2);
});

test('unmeasured intermediate labor remains partial, not a zero or eligible final capital allocation',()=>{
 const partial={...summary,productionPositions:1,productionPartialLaborPositions:1,stockProductionEstimate:'1200'};
 assert.equal(capitalPosition(partial).stock,capitalPosition(summary).stock);
 assert.equal(capitalPosition(partial).complete,false);
 assert.equal(monthlyCapital(Array.from({length:31},(_,i)=>day(i+1,partial)),policy,period,'2027-01-01').monthlyCost,null);
 assert.throws(()=>capitalPosition({...partial,productionPartialLaborPositions:2}));
});
