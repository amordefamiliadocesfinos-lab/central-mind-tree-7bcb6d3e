import test from 'node:test';
import assert from 'node:assert/strict';
import {moneyCents,remainingCents,requirePositiveMoney,validateManualPayment} from './manualMoney.ts';
test('cent boundary accepts exact amounts and rejects fractions, invalid and unsafe amounts',()=>{
 assert.equal(moneyCents('1,13'),113);assert.equal(moneyCents(0.29),29);
 for(const v of [1.001,NaN,Infinity,-1,'1e2','0.001','90071992547410.00',''])assert.equal(moneyCents(v),null);
 assert.throws(()=>requirePositiveMoney(0));
});
test('remaining avoids binary subtraction artifacts and exact full payment',()=>{
 assert.equal(remainingCents(0.3,0.1),20);
 assert.deepEqual(validateManualPayment(0.2,0.3,0.1),{amount:0.2,fullyPaid:true});
 assert.deepEqual(validateManualPayment(0.1,0.3,0.1),{amount:0.1,fullyPaid:false});
});
test('no rounding legacy fractions or allowing overpayment',()=>{
 for(const [value,principal,paid] of [[1,1.001,0],[1,2,1.001],[0.21,0.3,0.1],[0.001,1,0],[1,1,2]])assert.throws(()=>validateManualPayment(value,principal,paid));
});
