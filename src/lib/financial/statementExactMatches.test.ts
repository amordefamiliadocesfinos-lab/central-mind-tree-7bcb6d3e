import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestExactMovements,isTransferDescription,needsTransferReview,hasExistingStatementFact} from './statementExactMatches.ts';
const candidate=(id:string,value:string,extra:Record<string,unknown>={})=>({id,entryId:'e-'+id,mode:'movement' as const,date:'2026-12-01',value,accountId:'bank',eligible:true,description:'Movimento',...extra});
const row=(id:string,value:number,candidates:ReturnType<typeof candidate>[],status='duplicada')=>({id,value,date:'2026-12-01',status,candidates});
test('five unique exact movements are suggested, even with unrelated blocked obligations',()=>{
 const values=[0.25,607.09,12.31,5.99,0.01];
 const rows=values.map((v,i)=>row(String(i),v,[candidate(String(i),v.toFixed(2),{description:i===1?'Transferência para Nubank PJ':'Movimento'}),candidate('blocked'+i,'99',{mode:'entry',eligible:false})]));
 const before=structuredClone(rows);const matches=suggestExactMovements(rows,'bank');
 assert.equal(matches.size,5);assert.deepEqual([...matches.values()].map(c=>c.id),['0','1','2','3','4']);
 assert.deepEqual(rows,before);assert.equal(isTransferDescription(matches.get('1')!.description),true);
});
test('never suggest ambiguous, blocked, other-account, other-date or obligation matches',()=>{
 const rows=[
 row('ambiguous',1,[candidate('a','1'),candidate('b','1',{eligible:false})]),
 row('blocked',2,[candidate('c','2',{eligible:false})]),
 row('account',3,[candidate('d','3',{accountId:'other'})]),
 row('date',4,[candidate('e','4',{date:'2026-12-02'})]),
 row('obligation',5,[candidate('f','5',{mode:'entry'})]),
 row('imported',6,[candidate('g','6')],'ja_importada'),
 row('new',7,[candidate('h','7')],'nova'),
 row('fraction',8,[candidate('i','8.001')]),
 ];
 assert.equal(suggestExactMovements(rows,'bank').size,0);
});
test('shared destination across rows is not suggested, even if movement IDs differ',()=>{
 const rows=[row('1',1,[candidate('a','1',{entryId:'shared'})]),row('2',2,[candidate('b','2',{entryId:'shared'})]),row('3',3,[candidate('c','3')])];
 assert.deepEqual([...suggestExactMovements(rows,'bank').keys()],['3']);
});
test('ambiguity in another row also blocks destination',()=>{
 const rows=[row('1',1,[candidate('a','1')]),row('2',1,[candidate('a','1'),candidate('b','1')])];
 assert.equal(suggestExactMovements(rows,'bank').size,0);
});
test('unidentified PIX is not classified as supplier by fuzzy words',()=>{
 assert.equal(needsTransferReview('Pix enviado Amor de Família Doces Finos e Artesanais'),true);
 assert.equal(needsTransferReview('Pix recebido Cliente'),true);
 assert.equal(needsTransferReview('Transferência para Nubank PJ'),true);
 assert.equal(isTransferDescription('Pix enviado fornecedor'),false);
 assert.equal(needsTransferReview('Liberação de venda Mercado Livre'),false);
});

test('Priscila Maree credit 123.76 is new despite larger unrelated order obligations',()=>{
 const entries=[{value:'520.29',value_paid:'0'},{value:'432.00',value_paid:'0'}];
 assert.equal(hasExistingStatementFact(123.76,entries,0),false);
 assert.equal(hasExistingStatementFact(123.76,entries,1),true);
});
test('exact total or unpaid remainder still requires review, even with larger obligations',()=>{
 assert.equal(hasExistingStatementFact(123.76,[{value:'123.76',value_paid:'123.76'}],0),true);
 assert.equal(hasExistingStatementFact(123.76,[{value:'520.29',value_paid:'396.53'}],0),true);
 assert.equal(hasExistingStatementFact(123.76,[{value:'520.29',value_paid:'396.52'}],0),false);
 assert.equal(hasExistingStatementFact(123.76,[{value:'520.29',value_paid:'396.54'}],0),false);
 assert.equal(hasExistingStatementFact(123.76,[],0),false);
});
