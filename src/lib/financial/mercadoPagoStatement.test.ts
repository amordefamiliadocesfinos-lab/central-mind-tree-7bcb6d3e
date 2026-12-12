import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMercadoPagoText,parseMercadoPagoCells} from './mercadoPagoStatement.ts';

// Synthetic reproduction of the reported shape, using verified Core amounts.
// Identifiers are intentionally fictional; this is not the original bank file.
const report='\uFEFFINITIAL_BALANCE;CREDITS;DEBITS;FINAL_BALANCE\r\n606,84;18,56;-607,09;18,31\r\n\r\nRELEASE_DATE;TRANSACTION_TYPE;REFERENCE_ID;TRANSACTION_NET_AMOUNT;PARTIAL_BALANCE\r\n01-12-2026;Rendimentos;1750000000001;0,25;607,09\r\n01-12-2026;Pix enviado;1920000000001;-607,09;0,00\r\n07-12-2026;"Liberação; venda";1890000000001;12,31;12,31\r\n07-12-2026;Liberação de dinheiro;1880000000001;5,99;18,30\r\n09-12-2026;Rendimentos;1750000000002;0,01;18,31\r\n';
test('Mercado Pago: five transactions, not summary or identifiers',()=>{
 const rows=parseMercadoPagoText(report)!;
 assert.equal(rows.length,5);
 assert.deepEqual(rows.map(r=>[r.date,r.type,r.value]),[
 ['2026-12-01','entrada',0.25],['2026-12-01','saida',607.09],
 ['2026-12-07','entrada',12.31],['2026-12-07','entrada',5.99],['2026-12-09','entrada',0.01]]);
 assert.equal(rows[0].externalId,'1750000000001');
 assert.equal(rows[2].description,'Liberação; venda');
});
test('comma-delimited quoted CSV and reordered named columns',()=>{
 const csv='INITIAL_BALANCE,CREDITS,DEBITS,FINAL_BALANCE\n"1.000,00","1.234,56","-10,00","2.224,56"\nREFERENCE_ID,PARTIAL_BALANCE,TRANSACTION_NET_AMOUNT,RELEASE_DATE,TRANSACTION_TYPE\n001234,"2.234,56","1.234,56",2026-12-01,"Venda, cliente"\n001235,"2.224,56","-10,00",2026-12-02,Pix enviado';
 const rows=parseMercadoPagoText(csv)!;
 assert.equal(rows[0].externalId,'001234');
 assert.equal(rows[0].value,1234.56);
 assert.equal(rows[1].type,'saida');
});
test('spreadsheet cells are interpreted without serializing descriptions',()=>{
 const rows=parseMercadoPagoCells([
 ['INITIAL_BALANCE','CREDITS','DEBITS','FINAL_BALANCE'],['0','2','0','2'],
 ['RELEASE_DATE','TRANSACTION_TYPE','REFERENCE_ID','TRANSACTION_NET_AMOUNT','PARTIAL_BALANCE'],
 ['2026-12-01','Venda; cliente','0001','2','2']])!;
 assert.equal(rows[0].description,'Venda; cliente');
 assert.equal(rows[0].externalId,'0001');
});
test('missing header, invalid signs, date, incomplete file or broken balances never fall through',()=>{
 for(const broken of [
 report.replace('TRANSACTION_NET_AMOUNT','UNKNOWN_AMOUNT'),
 report.replace('-607,09;0,00','607,09;0,00'),
 report.replace('07-12-2026','31-02-2026'),
 report.replace('18,56;-607,09','18,57;-607,09'),
 report.replace('0,25;607,09','1750000000001;607,09'),
 report.replace('0,25;607,09','0,25;607,08'),
 report.replace(/09-12-2026;Rendimentos.*\r\n/,''),
 ])assert.throws(()=>parseMercadoPagoText(broken),/Extrato Mercado Pago/);
});
test('other ordinary CSV layouts remain on their established parser',()=>{
 assert.equal(parseMercadoPagoText('Data;Descrição;Valor\n01/12/2026;Venda;10,00'),null);
});
