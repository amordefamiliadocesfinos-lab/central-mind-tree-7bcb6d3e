import assert from 'node:assert/strict';
import {summarizeEscrowForecast,readEscrowForecastBatch,ESCROW_BATCH_LIMIT,escrowMarginSignal,escrowMarginGapCents} from './shopeeEscrowForecast.ts';
const o=(id,g,n)=>({status:'escrow_observed_not_settled',orderId:id,observedAt:'2026-12-23T20:00:00Z',commercialGrossCents:g,platformEscrowCents:n});
const rows=[{orderId:'a',open:115,registered:115},{orderId:'b',open:2000,registered:2000},{orderId:'c',open:3000,registered:3000},{orderId:'d',open:0,registered:4000}];
let r=summarizeEscrowForecast(rows,{a:{status:'observed',observation:o('a',115,1036)},b:{status:'unavailable'},d:{status:'observed',observation:o('d',4000,3500)}},{a:6.36});
assert.deepEqual([r.total,r.observed,r.unavailable,r.notConsulted,r.official,r.registered,r.difference,r.partialBalance,r.costCovered],[3,1,1,1,1036,115,921,400,1]);
r=summarizeEscrowForecast(rows,{a:{status:'observed',observation:o('other',115,1036)}});assert.equal(r.official,null);
r=summarizeEscrowForecast(rows,{a:{status:'observed',observation:o('a',115,0)}});assert.equal(r.official,0);
let active=0,max=0,count=0,calls=0;const ids=Array.from({length:ESCROW_BATCH_LIMIT+2},(_,i)=>String(i));
await readEscrowForecastBatch([...ids,ids[0]],async id=>{active++;calls++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,1));active--;return id==='1'?null:o(id,100,80);},new AbortController().signal,(id,record)=>{count++;if(id==='1')assert.equal(record.status,'unavailable');});
assert.equal(calls,ESCROW_BATCH_LIMIT);assert.equal(count,ESCROW_BATCH_LIMIT);assert.equal(max,3);
console.log('PASS: observed-only totals, matching basis, real zero vs absence, cost subtotal and bounded batch.');

const pair={small:{status:'observed',observation:o('small',1500,1000)},large:{status:'observed',observation:o('large',15000,10000)},zero:{status:'observed',observation:o('zero',1500,0)},fraction:{status:'observed',observation:o('fraction',101,101)}};
const small=escrowMarginSignal('small',pair,9),large=escrowMarginSignal('large',pair,75);
assert.ok(small.marginPct<large.marginPct);assert.equal(escrowMarginGapCents(small,true),200);assert.equal(escrowMarginGapCents(large,true),500);
assert.equal(escrowMarginGapCents(large,false),null);assert.equal(escrowMarginGapCents(escrowMarginSignal('zero',pair,1),true),null);assert.equal(escrowMarginGapCents(escrowMarginSignal('small',pair,null),true),null);assert.equal(escrowMarginGapCents(escrowMarginSignal('small',pair,7),true),0);assert.equal(escrowMarginGapCents(escrowMarginSignal('fraction',pair,0.71),true),1);
console.log('PASS: materiality in R$ differs from percentage; incomplete B1, zero escrow and unknown cost excluded.');
