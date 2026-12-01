/// <reference types="node" />
import {attributedNetCash} from './economicCashEvidence.ts';
import {reconcileEconomicPrediction} from '../economic-engine/reconciliation.ts';
import {compareReceiptGroup} from './settlementPreview.ts';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {projectRealizedCash,type CashMovementRow} from './realizedCash.ts';
import {strategicPosition,type PositionAccount,type PositionEntry} from './strategicPosition.ts';
import {projectCash} from './cashProjection.ts';
import {remainingCents,validateManualPayment} from './manualMoney.ts';
import {calculateAdjustedSettlement} from './adjustedSettlementCandidate.ts';
import {compareObligation,type ObligationComparison} from './d1ConsumerCompatibilityCandidate.ts';
// This executable consumes real PostgreSQL output from the existing disposable CI.
// No synthetic JSON substitutes for the SQL projection.
const file=process.env.FIN_D1_EXPORT_FILE;
assert.ok(file,'SQL export path required');
type Direction='receber'|'pagar';
type Movement={movement_id:string;entry_id:string;account_id:string;movement_date:string;legacy_cash:string;effective_cash:string;type:Direction};
type Account={account_id:string;legacy_balance:string;signed_delta:string|null;projected_balance:string|null;invalid_count:string;is_active:boolean};
type Period={movement_date:string;account_id:string;direction:Direction;legacy_cash:string;effective_cash:string;cash_delta:string;movement_count:string;unmapped_principal_count:string;invalid_count:string};
const exported:{obligations:(ObligationComparison&{type:Direction})[];movements:Movement[];accounts:Account[];periods:Period[]}=JSON.parse(readFileSync(file,'utf8'));
const rows=exported.obligations;
assert.equal(rows.length,3);
assert.equal(new Set(rows.map(r=>r.entry_id)).size,3);
for(const row of rows) {
 for(const key of ['original_value','legacy_paid','explicit_principal','unmapped_movements','effective_cash'] as const) assert.equal(typeof row[key],'string',key);
 assert.ok(row.explicit_remaining_principal===null||typeof row.explicit_remaining_principal==='string');
}
const read=(suffix:string)=>{
 const row=rows.find(r=>r.entry_id==='00000000-0000-0000-0000-00000000000'+suffix);
 assert.ok(row,'fixture row '+suffix);
 return compareObligation(row,'2026-11-20','2026-11-27');
};
const legacy=read('1');
assert.equal(legacy.basis,'unmapped');
assert.equal(legacy.legacyStatus,'pago');
assert.equal(legacy.principalPaid,null);
assert.equal(legacy.wouldBeFullySettled,null);
const partial=read('2');
assert.equal(partial.basis,'structured');
assert.equal(partial.principalPaid,15000n);
assert.equal(partial.principalRemaining,5000n);
assert.equal(partial.legacyPaid,14000n);
assert.equal(partial.effectiveCash,14600n);
assert.equal(partial.structuredStatus,'parcial');
assert.equal(partial.wouldBeFullySettled,false);
const full=read('3');
assert.equal(full.basis,'structured');
assert.equal(full.principalRemaining,0n);
assert.equal(full.legacyStatus,'parcial');
assert.equal(full.structuredStatus,'pago');
assert.equal(full.effectiveCash,9500n);
assert.equal(full.wouldBeFullySettled,true);
console.log('PASS SQL -> TypeScript: exact amounts, null unknown principal, partial, full, rectifications');

// Real existing read-side consumers, with synthetic metadata only where the
// disposable schema intentionally has no application fields. No UI or writer activation.
const byId=new Map(rows.map(r=>[r.entry_id,r]));
const movementRows=(basis:'legacy_cash'|'effective_cash'):CashMovementRow[]=>exported.movements.map(m=>{
 const e=byId.get(m.entry_id);assert.ok(e);
 assert.equal(e.type,m.type);
 return {id:m.movement_id,entry_id:m.entry_id,movement_date:m.movement_date,value:m[basis],
 account_id:m.account_id,account:{id:m.account_id,name:'fixture'},
 entry:{id:e.entry_id,type:e.type,description:'fixture',value:Number(e.original_value),value_paid:Number(e.legacy_paid),due_date:'2026-11-27'}};
});
const original=movementRows('legacy_cash'),effective=movementRows('effective_cash');
assert.equal(original.length,5);
assert.deepEqual(original.map(m=>m.id),effective.map(m=>m.id));
assert.deepEqual(original.map(m=>m.movement_date),effective.map(m=>m.movement_date));
const legacyCash=projectRealizedCash(original,'2026-11-01','2026-11-30');
const effectiveCash=projectRealizedCash(effective,'2026-11-01','2026-11-30');
assert.equal(legacyCash.incoming,330);assert.equal(effectiveCash.incoming,341);
assert.equal(legacyCash.outgoing,0);assert.equal(effectiveCash.outgoing,0);
assert.equal(projectRealizedCash(effective,'2026-11-27','2026-11-27').incoming,146);
assert.equal(projectRealizedCash(effective,'2026-11-02','2026-11-02').incoming,95);
for(const p of exported.periods){
 assert.equal(p.invalid_count,'0');
 const matches=(ms:CashMovementRow[])=>ms.filter(m=>m.account_id===p.account_id&&m.entry?.type===p.direction);
 const l=projectRealizedCash(matches(original),p.movement_date,p.movement_date);
 const e=projectRealizedCash(matches(effective),p.movement_date,p.movement_date);
 const key=p.direction==='receber'?'incoming':'outgoing';
 assert.equal(l[key],Number(p.legacy_cash));assert.equal(e[key],Number(p.effective_cash));
 assert.equal(e[key]-l[key],Number(p.cash_delta));assert.equal(e.movements.length,Number(p.movement_count));
}
assert.equal(exported.accounts.length,1);
const a=exported.accounts[0];
assert.equal(a.invalid_count,'0');assert.equal(Number(a.legacy_balance),330);assert.equal(Number(a.signed_delta),11);assert.equal(Number(a.projected_balance),341);
const accounts=(basis:'legacy_balance'|'projected_balance'):PositionAccount[]=>exported.accounts.map(row=>{
 assert.equal(row.invalid_count,'0');const balance=row[basis];assert.notEqual(balance,null);
 return {id:row.account_id,type:'caixa',is_active:row.is_active,current_balance:balance!};
});
// Due dates and account type here are fixture metadata, NOT claimed production facts.
const today='2026-11-27';
const all=rows.map(row=>({row,comparison:compareObligation(row,today,today)}));
const known=all.filter(x=>x.comparison.basis==='structured');
const unknown=all.filter(x=>x.comparison.basis!=='structured');
assert.equal(unknown.length,1);assert.equal(unknown[0].comparison.principalRemaining,null);
assert.equal(known.length,2);
const centsText=(c:bigint)=>(c/100n).toString()+'.'+(c%100n).toString().padStart(2,'0');
// Compare only the same explicitly structured subset on both sides. Never
// certify a complete principal forecast by treating unknown obligations as zero.
const entries=(basis:'legacy'|'principal'):PositionEntry[]=>known.map(({row,comparison})=>{
 const paid=basis==='legacy'?row.legacy_paid:centsText(comparison.principalPaid!);
 return {id:row.entry_id,type:row.type,value:row.original_value,value_paid:paid,due_date:today};
});
const legacyPosition=strategicPosition(accounts('legacy_balance'),entries('legacy'),today);
const structuredPosition=strategicPosition(accounts('projected_balance'),entries('principal'),today);
assert.equal(legacyPosition.cash,330);assert.equal(structuredPosition.cash,341);
assert.equal(legacyPosition.receivable,70);assert.equal(structuredPosition.receivable,50);
const legacyForecast=projectCash(accounts('legacy_balance'),entries('legacy'),today,30);
const structuredForecast=projectCash(accounts('projected_balance'),entries('principal'),today,30);
assert.equal(legacyForecast.opening,330);assert.equal(legacyForecast.incoming,70);assert.equal(legacyForecast.closing,400);
assert.equal(structuredForecast.opening,341);assert.equal(structuredForecast.incoming,50);assert.equal(structuredForecast.closing,391);
assert.equal(structuredForecast.days[0].events.length,1);
assert.equal(structuredForecast.days[0].events[0].id,partial.entryId);
console.log('PASS SQL -> actual FIN-F11, strategicPosition and projectCash: no double-count, same effective date, exact fixture totals; structured subset only, 1 unknown principal excluded explicitly; no production certification');

// The current simple payment validator consumes the paid basis it receives.
// Prove why its legacy input cannot be used for a structured obligation.
const paidRow=rows.find(r=>r.entry_id===full.entryId)!;
assert.equal(remainingCents(paidRow.original_value,paidRow.legacy_paid),1000);
assert.equal(validateManualPayment('10.00',paidRow.original_value,paidRow.legacy_paid).fullyPaid,true);
assert.equal(remainingCents(paidRow.original_value,centsText(full.principalPaid!)),0);
assert.throws(()=>validateManualPayment('10.00',paidRow.original_value,centsText(full.principalPaid!)));
const partialRow=rows.find(r=>r.entry_id===partial.entryId)!;
assert.equal(remainingCents(partialRow.original_value,partialRow.legacy_paid),6000);
assert.equal(remainingCents(partialRow.original_value,centsText(partial.principalPaid!)),5000);
assert.equal(validateManualPayment('50.00',partialRow.original_value,partialRow.legacy_paid).fullyPaid,false);
assert.equal(validateManualPayment('50.00',partialRow.original_value,centsText(partial.principalPaid!)).fullyPaid,true);
// Candidate calculator consumes explicitly known principal, not the effective cash.
// This is a preview; no simulated payment is persisted and no CRM event is emitted.
const next=calculateAdjustedSettlement({direction:partialRow.type,remainingPrincipal:centsText(partial.principalRemaining!),principal:'50.00',discount:'5.00',fee:'2.00'});
assert.equal(next.principal,5000n);assert.equal(next.cash,4300n);assert.equal(next.remainingPrincipal,0n);assert.equal(next.fullySettled,true);
assert.throws(()=>calculateAdjustedSettlement({direction:partialRow.type,remainingPrincipal:centsText(partial.principalRemaining!),principal:'60.00'}));
// Retification changed effective cash from 90 to 95; it did not create principal
// or another payment-confirmed fact. Unknown principal cannot authorize a D1 payment.
assert.equal(full.principalPaid,10000n);assert.equal(full.effectiveCash,9500n);
assert.equal(legacy.wouldBeFullySettled,null);assert.equal(legacy.principalRemaining,null);
console.log('PASS SQL -> actual manual payment validation and adjusted settlement candidate: false legacy remainder, exact principal cap, distinct net cash, no new payment fact');

// Marketplace comparison must use effective cash once, not settled principal.
// Store identifiers below are fixture metadata, never a production inference.
const observed=exported.movements.filter(m=>m.movement_date==='2026-11-02');
assert.equal(observed.length,1);
const receiptBasis=(basis:'legacy_cash'|'effective_cash')=>observed.map(m=>({id:m.movement_id,value:m[basis],movement_date:m.movement_date,account_id:m.account_id,entry:{channel_account_id:'fixture-shop'}}));
const receiptAccount=observed[0].account_id;
assert.equal(compareReceiptGroup(receiptBasis('legacy_cash'),'2026-11-02',receiptAccount,'fixture-shop','95.00')?.matches,false);
assert.equal(compareReceiptGroup(receiptBasis('effective_cash'),'2026-11-02',receiptAccount,'fixture-shop','95.00')?.matches,true);
assert.equal(compareReceiptGroup(receiptBasis('effective_cash'),'2026-11-02',receiptAccount,'fixture-shop','100.00')?.matches,false);
console.log('PASS SQL -> receipt comparison: effective movement once, not principal; fixture identity only');

// Fixture has a single explicitly attributed net receipt. Attribution and
// conciliation flags are synthetic here, not inferred from amount or date.
const netEvidence=attributedNetCash(observed.map(m=>({id:m.movement_id,direction:m.type,value:m.effective_cash})));
assert.equal(netEvidence?.amount,95);
const economicInput={predictedRepasse:95,orderGross:100,settlementOrderGross:100,settlementOrderFee:5,settlementOrderNet:95,settlementGross:100,settlementFee:5,settlementNet:95,settlementOrderCount:1,financialGrossRealized:null,financialCashObserved:95,financialConciliated:true,financialAttributionComplete:true};
assert.equal(reconcileEconomicPrediction(economicInput).financialNet,null);
const economicResult=reconcileEconomicPrediction({...economicInput,financialNetEvidence:netEvidence});
assert.equal(economicResult.financialNet,95);assert.equal(economicResult.status,'reconciled');
assert.equal(economicResult.predictedVsFinancialDelta,0);
assert.equal(full.principalPaid,10000n);
assert.equal(reconcileEconomicPrediction({...economicInput,financialNetEvidence:attributedNetCash(observed.map(m=>({id:m.movement_id,direction:m.type,value:m.legacy_cash})))}).status,'partial');
console.log('PASS SQL -> economic reconciliation: effective cash once, not principal, independent attribution required');
