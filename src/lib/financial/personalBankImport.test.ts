import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBankPreview,previewDelta,reviewKind,signedCents,validateImportReceipt} from './personalBankImport.ts';

const header='id;data;descricao;valor\n';
test('CSV preserves quoted descriptions, signs, stable IDs and exact cents',()=>{
 const p=parseBankPreview('\uFEFF'+header+'one;15/09/2026;"Mercado; compra";-10,25\r\ntwo;2026-09-16;Salário;100.00','csv');
 assert.equal(p.rows[0].fact.description,'Mercado; compra');
 assert.equal(p.rows[0].fact.type,'pagar');
 assert.equal(p.rows[0].fact.movement_date,'2026-09-15');
 assert.equal(p.rows[1].fact.type,'receber');
 assert.equal(previewDelta(p.rows),8975);
});
test('CSV rejects invalid dates, zero, duplicate identity and ambiguous columns',()=>{
 for(const body of ['a;31/02/2026;Compra;-10','a;2026-09-15;Compra;0','a;2026-09-15;Compra;1.001','a;2026-09-15;Compra;-10\na;2026-09-16;Compra;-10','a;2026-09-15;Compra;-10;extra','a;2026-09-15;"Compra;-10']){
  assert.throws(()=>parseBankPreview(header+body,'csv'));
 }
});
test('payment and transfer descriptions require distinct review',()=>{
 assert.equal(reviewKind('PAGAMENTO CARTÃO PLATINUM'),'card');
 assert.equal(reviewKind('PIX TRANSFERÊNCIA'),'transfer');
 assert.equal(reviewKind('APLICAÇÃO'),'transfer');
 assert.equal(reviewKind('Mercado'),'ordinary');
});
const ofx=(id='abc')=>'<OFX><BANKTRANLIST><STMTTRN><DTPOSTED>20260915000000<TRNAMT>-12.34<FITID>'+id+'<MEMO>Mercado</STMTTRN></BANKTRANLIST></OFX>';
test('OFX requires a unique bank account list and FITID',()=>{
 assert.equal(parseBankPreview(ofx(),'ofx').rows[0].fact.external_id,'ofx:abc');
 assert.equal(parseBankPreview(ofx(),'ofx').rows[0].cents,1234);
 assert.throws(()=>parseBankPreview(ofx(''),'ofx'));
 assert.throws(()=>parseBankPreview(ofx()+ofx(),'ofx'));
 assert.throws(()=>parseBankPreview('<CCSTMTTRNRS>'+ofx(),'ofx'));
});
test('receipt validates scope, count and replay accounting',()=>{
 const receipt={contract:'fin-mc-new-facts-v1',context_id:'c',account_id:'a',kind:'bank',count:2,new_count:1,balance_after:'86.2500',rows:[{entry_id:'e',movement_id:'m',hash:'h',replayed:false},{entry_id:'e2',movement_id:'m2',hash:'h2',replayed:true}]};
 assert.deepEqual(validateImportReceipt(receipt,'c','a',2),{newCount:1,balance:8625});
 assert.throws(()=>validateImportReceipt(receipt,'other','a',2));
 assert.throws(()=>validateImportReceipt({...receipt,new_count:2},'c','a',2));
 assert.throws(()=>validateImportReceipt({...receipt,balance_after:'86.251'},'c','a',2));
 assert.equal(signedCents('-10.50'),-1050);
});