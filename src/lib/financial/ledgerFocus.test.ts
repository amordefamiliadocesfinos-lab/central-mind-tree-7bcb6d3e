import test from 'node:test';
import assert from 'node:assert/strict';
import { allContacts, contactChoices, focusEntries } from './ledgerFocus.ts';

const rows = [
  { type: 'pagar', contact_id: 'a', contact: {id:'a',name:'Loja'}, purchase_order_id: 'c' },
  { type: 'pagar', contact_id: 'b', contact: {id:'b',name:'Loja'}, order_id: 'v' },
  { type: 'receber', contact: {id:'a',name:'Loja'}, order_id:'v' },
  { type: 'receber', purchase_order_id:'c' },
];
test('isolates exact contacts even with identical names and permits missing contacts',()=>{
  assert.equal(contactChoices(rows).length,3);
  assert.equal(new Set(contactChoices(rows).map(c=>c.label)).size,3);
  assert.deepEqual(focusEntries(rows,{contact:'a',linked:false}),[rows[0],rows[2]]);
  assert.deepEqual(focusEntries(rows,{contact:'unassigned',linked:false}),[rows[3]]);
});
test('a payable requires a purchase, a receivable requires an order and a stale contact never broadens results',()=>{
  assert.deepEqual(focusEntries(rows,{contact:'',linked:true}),[rows[0],rows[2]]);
  assert.deepEqual(focusEntries(rows,{contact:'b',linked:true}),[]);
  assert.deepEqual(focusEntries(rows,{contact:'missing',linked:false}),[]);
  assert.equal(focusEntries(rows,allContacts),rows);
});
