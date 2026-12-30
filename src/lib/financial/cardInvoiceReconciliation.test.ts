import test from 'node:test';
import assert from 'node:assert/strict';
import {
 parseCardInvoiceReference,proveExistingCardInvoiceLinks,projectCardManagementCycles,
 payableStatementProjection,activeCarryCents,
} from './cardInvoiceReconciliation.ts';

const bank='c1812693-1751-4e47-ab82-91ecd0843c2a';
const card='9b409139-9f8a-4c1c-b2c7-8aeccb72f12c';
const payment='6d064070-4263-4f09-92db-fa31a8974f80';
const creditId='2e04efdd-e956-4af3-9ef6-14474b6ae2f8';
const marker=`FIN04-CARD:${card}:2026-12-17:2027-01-17:550401`;
const payments=[{id:payment,document_number:marker,type:'pagar',account_id:bank,value:'5058.00',value_paid:'5058.00',payment_date:'2026-12-17',is_conciliated:true}];
const movements=[{entry_id:payment,account_id:bank,value:'5058.00',movement_date:'2026-12-17'}];
const credits=[{id:creditId,account_id:card,type:'receber',value:'103.20',value_paid:'103.20',payment_date:'2026-12-23'}];
const links=proveExistingCardInvoiceLinks(payments,movements,credits);

test('bank statement link is a documented reference, never a second cash movement',()=>{
 assert.deepEqual(parseCardInvoiceReference(marker),{cardId:card,dueDate:'2026-12-17',nextDueDate:'2027-01-17',statementCents:550401});
 assert.equal(links.length,1);
 assert.equal(links[0].bankEntryId,payment);
 assert.equal(links[0].statementCents,550401);
 assert.equal(links[0].bankPaidCents,505800);
 assert.equal(links[0].carriedCents,44601);
 assert.equal(links[0].creditCents,10320);
 assert.equal(linkedCardCarry(),34281);
});
function linkedCardCarry(){return activeCarryCents(links,'2027-01-01','2027-01-31','due_date').cents;}

test('fail closed for nonexistent or duplicate bank proof',()=>{
 assert.throws(()=>proveExistingCardInvoiceLinks(payments,[],credits),/Movimento bancário/);
 assert.throws(()=>proveExistingCardInvoiceLinks([...payments,...payments],movements,credits),/Mais de um pagamento/);
 assert.throws(()=>proveExistingCardInvoiceLinks(payments,[{...movements[0],value:'10116.00'}],credits),/Movimento bancário/);
 assert.throws(()=>proveExistingCardInvoiceLinks([{...payments[0],document_number:`FIN04-CARD:${card}:2026-12-17:2027-01-17:500000`}],movements,credits),/Pagamento excede a fatura/);
 assert.throws(()=>proveExistingCardInvoiceLinks([{...payments[0],is_conciliated:false}],movements,credits),/Pagamento bancário/);
 assert.throws(()=>proveExistingCardInvoiceLinks([{...payments[0],value_paid:'0'}],movements,credits),/Pagamento bancário/);
});

test('41 card charges are expense history but not 41 duplicate bank payables',()=>{
 const december=Array.from({length:40},(_,i)=>({type:'pagar',account_id:card,due_date:'2026-12-17',value:100,value_paid:0,id:String(i)}));
 december.push({type:'pagar',account_id:card,due_date:'2026-12-17',value:1503.99,value_paid:0,id:'41'});
 const bankEntry={type:'pagar',account_id:bank,due_date:'2026-12-17',value:5058,value_paid:5058,id:payment};
 const project=payableStatementProjection([...december,bankEntry],links,{startDate:'2026-12-01',endDate:'2026-12-31',dateBasis:'due_date'});
 assert.equal(project.entries.length,1);
 assert.equal(project.entries[0].id,payment);
 assert.equal(project.carry.cents,0);
 const january=payableStatementProjection([{type:'pagar',account_id:card,due_date:'2027-01-17',value:7027.66,value_paid:0,id:'jan'}],links,{startDate:'2027-01-01',endDate:'2027-01-31',dateBasis:'due_date'});
 assert.equal(january.entries.length,1);
 assert.equal(january.carry.cents,34281);
 assert.equal(Number(january.entries[0].value)+january.carry.cents/100,7370.47);
});

test('card display shows bank paid, carried and credit without fictitious item payment',()=>{
 const cycles=[
 {due_date:'2026-12-17',entries:41,principal:'5503.99',paid:'0.00',credit:'0.00',remaining:'5503.99'},
 {due_date:'2027-01-17',entries:49,principal:'7027.66',paid:'0.00',credit:'0.00',remaining:'7027.66'},
 ];
 const projected=projectCardManagementCycles(cycles,links,card);
 assert.deepEqual(projected.map(c=>({date:c.due_date,principal:c.principal,paid:c.paid,credit:c.credit,remaining:c.remaining,carried:c.carried})),[
  {date:'2026-12-17',principal:'5504.01',paid:'5058.00',credit:'0.00',remaining:'0.00',carried:'446.01'},
  {date:'2027-01-17',principal:'7473.67',paid:'0.00',credit:'103.20',remaining:'7370.47',carried:undefined},
 ]);
 assert.equal(cycles[0].paid,'0.00','raw purchase payment must remain untouched');
 assert.equal(737049-Math.round(Number(projected[1].remaining)*100),2,'2 cents remain documentary, not a cash event');
});

test('other cards, unsourced payments and alternate date bases are unchanged',()=>{
 const other={type:'pagar',account_id:'another-card',due_date:'2026-12-17',value:432.10,value_paid:0};
 assert.equal(payableStatementProjection([other],links,{startDate:'2026-12-01',endDate:'2026-12-31'}).entries.length,1);
 assert.equal(activeCarryCents(links,'2027-01-01','2027-01-31','payment_date').cents,0);
 assert.equal(activeCarryCents(links,'2026-12-01','2026-12-31','due_date').cents,0);
});

test('a channel filter keeps purchases consolidated but does not attribute whole-card carry to that channel',()=>{
 const purchase={type:'pagar',account_id:card,due_date:'2026-12-17',value:40,value_paid:0};
 const period={startDate:'2026-12-01',endDate:'2027-01-31',dateBasis:'due_date'};
 const filtered=payableStatementProjection([purchase],links,{...period,channelFiltered:true});
 assert.deepEqual(filtered.entries,[]);
 assert.equal(filtered.carry.cents,0);
 assert.equal(payableStatementProjection([purchase],links,period).carry.cents,34281);
});
