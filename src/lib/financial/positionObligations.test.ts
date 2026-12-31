import test from 'node:test';
import assert from 'node:assert/strict';
import { positionObligations } from './positionObligations.ts';
import { strategicPosition } from './strategicPosition.ts';
import { projectCash } from './cashProjection.ts';

const purchase = {id:'item',type:'pagar',value:'110.00',value_paid:0,due_date:'2026-12-10',account_id:'card'};
const link = {cardId:'card',bankEntryId:'paid',dueDate:purchase.due_date,nextDueDate:'2027-01-10',
  statementCents:11000,bankPaidCents:8000,carriedCents:3000,creditCents:101};
const bank = {id:'bank',type:'banco',is_active:true,current_balance:100};
test('both reports carry the unpaid statement only once, with credits and independent purchases',()=>{
  const other = {...purchase, id:'other',account_id:'other-card',value:'10.00'};
  const entries = [purchase,other];
  const projection = positionObligations(entries,[link]);
  assert.deepEqual(entries,[purchase,other]);
  assert.equal(projection.length,2);
  assert.equal(projection[1].due_date,link.nextDueDate);
  assert.equal(strategicPosition([bank],projection,'2026-12-31').payable,38.99);
  const flow = projectCash([bank],projection,'2026-12-31',30);
  assert.equal(flow.outgoing,38.99);
  assert.equal(flow.overduePayables,10);
});
test('no purchase duplication when carried balance is cleared, individual payment conflict stops projection',()=>{
  assert.deepEqual(positionObligations([purchase],[{...link, creditCents:3000}]),[]);
  assert.deepEqual(positionObligations([purchase],[]),[purchase]);
  assert.throws(()=>positionObligations([{...purchase,value_paid:1}],[link]),/individual/);
});
