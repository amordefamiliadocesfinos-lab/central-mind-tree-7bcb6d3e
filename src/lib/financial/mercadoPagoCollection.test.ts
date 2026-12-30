import test from 'node:test';
import assert from 'node:assert/strict';
import {collectionExportDate,isMercadoPagoCollection,parseMercadoPagoCollection} from './mercadoPagoCollection.ts';
const fields=['operation_id','order_id','external_reference','tracking_number','item_id','seller_custom_field','date_created_short','date_approved_short','date_released_short','status','status_detail','operation_type','marketplace','shipment_status','transaction_amount','net_received_amount','mercadopago_fee','marketplace_fee','shipping_cost','coupon_fee','financing_fee','amount_refunded','claim_id','chargeback_id','counterpart_name'];
const values=['12345678901234567890','2000000000000000','48900000000','TRACK-TEST','MLB123','SKU-TEST','2026-12-17','2026-12-17','2027-01-03','approved','accredited','regular_payment','MELI','delivered','69.90','27.12','-1.92','-9.14','-29.50','0.0','-2.22','0.0','','','"Cliente, teste"'];
const csv=fields.map(k=>'Campo ('+k+')').join(',')+'\r\n'+values.join(',');
test('collection parses official signed fees, cents, identifiers and release date without buyer data',()=>{
 const [r]=parseMercadoPagoCollection(csv);
 assert.equal(r.operation_id,'12345678901234567890');
 assert.equal(r.net_cents,2712);assert.equal(r.gross_cents,6990);
 assert.equal(r.financing_cents,-222);assert.equal(r.shipping_cents,-2950);
 assert.equal(r.release_date,'2027-01-03');assert.equal(r.disputed,false);
 assert.equal('counterpart_name' in r,false);
});
test('collection with invalid money, date and refund stays explicit for server review',()=>{
 const row=values.slice();row[15]='27.123';row[8]='2027-02-30';row[21]='1.25';row[22]='claim-test';
 const [r]=parseMercadoPagoCollection(fields.join(',')+'\n'+row.join(','));
 assert.equal(r.net_cents,null);assert.equal(r.release_date,'');assert.equal(r.refunded_cents,125);assert.equal(r.disputed,true);
});
test('requires original collection report, not bank statement; filename date is validated',()=>{
 assert.equal(isMercadoPagoCollection(csv),true);
 assert.throws(()=>parseMercadoPagoCollection('INITIAL_BALANCE,CREDITS,DEBITS,FINAL_BALANCE\n0,10,0,10'));
 assert.throws(()=>parseMercadoPagoCollection('operation_id,net_received_amount\n123,1.25'));
 assert.equal(collectionExportDate('collection-20261230153553-bfe5.csv'),'2026-12-30');
 assert.equal(collectionExportDate('collection-20260230153553-bfe5.csv'),'');
});
