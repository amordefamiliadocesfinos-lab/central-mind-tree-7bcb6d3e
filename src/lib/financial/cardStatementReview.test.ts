import test from 'node:test';
import assert from 'node:assert/strict';
import {readCardOfxHeader,reviewCardStatement,prepareCardPurchases,groupCardPayments,type CardEntry,type CardLine} from './cardStatementReview.ts';
const header=readCardOfxHeader('<CCSTMTRS><CURDEF>BRL<DTSTART>20260910<DTEND>20261010<LEDGERBAL><BALAMT>-155.11</LEDGERBAL></CCSTMTRS>');
const line=(id:string,value:number,description:string,externalId:string,type:CardLine['type']='saida')=>({id,hash:id,date:'2026-09-17',description,value,externalId,type});
const entry=(l:ReturnType<typeof line>,patch:Partial<CardEntry>={}):CardEntry=>({id:l.id,import_hash:l.hash,account_id:'card',type:'pagar',value:l.value,value_paid:l.value,due_date:l.date,payment_date:'2026-10-19',lifecycle_status:'active',import_source:'extrato_cartao',is_conciliated:false,...patch});
test('card purchases and fees, different identifiers and separate previous invoice payment',()=>{
 const lines=[line('a',50,'Fuel','1'),line('b',50,'Fuel','2'),line('c',50,'Subscription','3'),line('d',5.10,'IOF','3'),line('p',4949.83,'Pagamento recebido','4','entrada')];
 const result=reviewCardStatement(lines,lines.slice(0,4).map(l=>entry(l)),'card',header,[{date:'2026-09-17',accountName:'Caixa',count:43,cents:494984}]);
 assert.equal(result.debitCount,4);assert.equal(result.found,4);assert.equal(result.paidCount,4);assert.equal(result.debitCents,15510);assert.equal(result.balanceDifference,1);
 assert.equal(result.rows[4].status,'payment');assert.equal(result.rows[4].delta,1);assert.equal(result.conciliatedCount,0);
});
test('unknown and mismatched purchases are review only; generic credit is not invoice payment',()=>{
 const a=line('a',50,'Fuel','1'),b=line('b',10,'Store','2'),c=line('c',10,'Estorno','3','entrada');
 const result=reviewCardStatement([a,b,c],[entry(a,{account_id:'other'})],'card',header,[]);
 assert.deepEqual(result.rows.map(l=>l.status),['review','not_found','credit']);
 assert.equal(result.found,0);
});
test('repeated exact identity is not counted twice and no balance is invented',()=>{
 const a=line('a',50,'Fuel','1');
 const r=reviewCardStatement([a,a],[entry(a)],'card',readCardOfxHeader('<CCSTMTRS><CURDEF>BRL</CCSTMTRS>'),[]);
 assert.equal(r.found,0);assert.equal(r.balanceDifference,null);assert.ok(r.rows.every(l=>l.status==='review'));
});

test('prepare only new card expenses, keep distinct identifiers and require review for nearby historical facts',()=>{
 const lines=[line('a',50,'Fuel','1'),line('b',50,'Fuel','2'),line('c',19,'Other','3'),line('d',21,'Missing FITID',''),line('p',100,'Pagamento recebido','5','entrada')];
 const review=reviewCardStatement(lines,[],'card',header,[]);
 const draft=prepareCardPurchases(review,[{import_hash:'old',due_date:'2026-09-18',value:'19.00'}]);
 assert.deepEqual(draft.candidates.map(r=>r.hash),['a','b']);
 assert.deepEqual(draft.needsReview,['c','d']);
 assert.equal(draft.candidates.reduce((sum,r)=>sum+r.cents,0),10000);
});

test('historical invoice payment on inactive cash account remains reviewable without reactivation',()=>{
 const movements=Array.from({length:34},(_,i)=>({account_id:'legacy',movement_date:'2026-11-17',value:i===0?'3629.20':'1.00'}));
 const groups=groupCardPayments(movements,[{id:'legacy',name:'Caixa legado',type:'caixa',is_active:false}]);
 assert.deepEqual(groups,[{date:'2026-11-17',accountName:'Caixa legado (histórica/inativa)',count:34,cents:366220}]);
 const payment={...line('p',3662.21,'Pagamento recebido','p','entrada'),date:'2026-11-17'};
 assert.equal(reviewCardStatement([payment],[],'card',header,groups).rows[0].delta,-1);
});
test('payment groups preserve account identity and fail closed for unresolved or incompatible accounts',()=>{
 const m={account_id:'a',movement_date:'2026-11-17',value:'1.00'};
 const a={id:'a',name:'Same',type:'banco',is_active:true};
 assert.equal(groupCardPayments([m,{...m,account_id:'b'}],[a,{...a,id:'b'}]).length,2);
 assert.throws(()=>groupCardPayments([m],[]),/não identificada/);
 assert.throws(()=>groupCardPayments([{...m,account_id:null}],[a]),/não identificada/);
 assert.throws(()=>groupCardPayments([m],[{...a,type:'cartao'}]),/não identificada/);
 assert.throws(()=>groupCardPayments([{...m,value:'1.001'}],[a]),/centavos/);
});

test('purchase stays recognized after reviewed invoice due date correction or link',()=>{
 const a=line('a',528.88,'Fixture linked supplier','1');
 const result=reviewCardStatement([a],[entry(a,{due_date:'2026-10-17',import_transaction_date:a.date,value_paid:0,payment_date:null})],'card',header,[]);
 assert.equal(result.found,1);assert.equal(result.rows[0].dueDate,'2026-10-17');assert.equal(result.rows[0].paid,0);
 const b=line('b',528.88,'Other supplier','2');
 const draft=prepareCardPurchases(reviewCardStatement([b],[],'card',header,[]),[{import_hash:'other',due_date:'2026-10-17',import_transaction_date:a.date,value:'528.88'}]);
 assert.deepEqual(draft.needsReview,['b']);
});

test('compra registrada primeiro: parcela existente mesmo fora da janela impede importação comum',()=>{
 const a=line('a',38.75,'Fixture card installment','FITID');
 const review=reviewCardStatement([a],[],'card',header,[]);
 const draft=prepareCardPurchases(review,[{purchase_order_id:'pc',import_hash:null,due_date:'2026-10-10',value:38.75}]);
 assert.deepEqual(draft.candidates,[]);assert.deepEqual(draft.needsReview,['a']);
});
