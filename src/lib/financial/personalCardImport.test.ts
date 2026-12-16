import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCardPreview,cardPurchasePayload,validateCardReceipt,verifyCardEntries,reviewOwnTransferPairs} from './personalCardImport.ts';
import {parseBankPreview} from './personalBankImport.ts';
const tx=(id:string,amount:string,desc:string)=>'<STMTTRN><DTPOSTED>20261201<TRNAMT>'+amount+'<FITID>'+id+'<MEMO>'+desc+'</STMTTRN>';
const doc=(lines:string)=>'<OFX><CCSTMTRS><CURDEF>BRL<BANKTRANLIST>'+lines+'</BANKTRANLIST></CCSTMTRS></OFX>';
test('card OFX separates purchases, payments, credits and adjustments',()=>{
 const rows=parseCardPreview(doc(tx('p','-20.00','Mercado')+tx('q','100.00','Pagamento de fatura')+tx('r','10.00','Estorno')+tx('s','-5.00','Ajuste')));
 assert.deepEqual(rows.map(r=>r.kind),['purchase','payment','credit','review']);
 assert.throws(()=>parseCardPreview(doc(tx('p','-20.00','Mercado')+tx('p','-20.00','Mercado'))));
 assert.throws(()=>parseCardPreview(doc(tx('p','-20.00','Mercado')).replace('BRL','USD')));
 assert.throws(()=>parseCardPreview(doc(tx('p','-20.00','Mercado')).replace('CCSTMTRS','STMTRS')));
 const payload=cardPurchasePayload([rows[0]],'2026-12-20',{'ofx:p':'cat'});
 assert.deepEqual(payload[0],{external_id:'ofx:p',type:'pagar',description:'Mercado',value:'20.00',movement_date:'2026-12-01',due_date:'2026-12-20',category_id:'cat'});
 assert.throws(()=>cardPurchasePayload([rows[1]],'2026-12-20',{'ofx:q':'cat'}));
 assert.throws(()=>cardPurchasePayload([rows[0]],'2026-11-30',{'ofx:p':'cat'}));
 assert.throws(()=>cardPurchasePayload([rows[0]],'2026-12-20',{}));
});
test('card receipt and readback reject cash movement or altered obligations',()=>{
 const h='a'.repeat(64),raw={contract:'fin-mc-new-facts-v1',context_id:'ctx',account_id:'card',kind:'card',count:1,new_count:1,balance_before:'0',balance_after:'0',rows:[{entry_id:'e',movement_id:null,hash:h,replayed:false}]};
 const receipt=validateCardReceipt(raw,'ctx','card',1);
 assert.throws(()=>validateCardReceipt({...raw,balance_after:'-20'},'ctx','card',1));
 assert.throws(()=>validateCardReceipt({...raw,rows:[{...raw.rows[0],movement_id:'m'}]},'ctx','card',1));
 const payload=cardPurchasePayload(parseCardPreview(doc(tx('p','-20.00','Mercado'))),'2026-12-20',{'ofx:p':'cat'});
 const entry={id:'e',context_id:'ctx',account_id:'card',type:'pagar',description:'Mercado',value:'20',due_date:'2026-12-20',import_transaction_date:'2026-12-01',category_id:'cat',import_hash:h,import_source:'extrato_cartao',lifecycle_status:'active'};
 assert.doesNotThrow(()=>verifyCardEntries([entry],receipt,payload,'ctx','card'));
 assert.throws(()=>verifyCardEntries([{...entry,category_id:'other'}],receipt,payload,'ctx','card'));
 assert.throws(()=>verifyCardEntries([{...entry,context_id:'other'}],receipt,payload,'ctx','card'));
});
test('transfer review finds exact pairs, marks ambiguity and excludes card/ordinary facts',()=>{
 const from=parseBankPreview('id;data;descricao;valor\na;2026-12-01;PIX enviado;-50\nb;2026-12-02;PIX enviado;-20\nc;2026-12-02;PIX enviado;-20\nd;2026-12-01;Pagamento fatura;-30','csv').rows;
 const to=parseBankPreview('id;data;descricao;valor\ne;2026-12-01;PIX recebido;50\nf;2026-12-02;PIX recebido;20\ng;2026-12-01;PIX recebido;30\nh;2026-12-03;PIX recebido;50','csv').rows;
 const pairs=reviewOwnTransferPairs('a','b',from,to);
 assert.deepEqual(pairs.map(x=>[x.cents,x.unique]),[[5000,true],[2000,false]]);
 assert.throws(()=>reviewOwnTransferPairs('a','a',from,to));
});
