import assert from 'node:assert/strict';
import {shopeeReceivablesPanorama} from './shopeeReceivablesPanorama.ts';
const base=(id,shop,due,value,paid=0)=>({id,order_id:'order-'+id,channel_account_id:shop,due_date:due,value,value_paid:paid,value_supplier_credit:0,value_historical_settlement:0,order:{id:'order-'+id,order_number:'SN-'+id,channel:'shopee',channel_account_id:shop,status:'pendente',operational_status:'preparing',deleted_at:null}});
const rows=[base('a','s1','2027-01-09','100.10','20.10'),base('b','s2','2027-01-10','40.01'),base('c','s1','2026-12-22','10'),base('d','s1','2027-02-20','8'),base('e','s2','2027-01-11','5','5')];
const shops=[{id:'s1',name:'A'},{id:'s2',name:'B'},{id:'s3',name:'C'}],reviews=[{id:'r1',order_id:'order-a',prediction_snapshot_id:'p1',created_at:'2026-12-23T12:00:00Z'},{id:'r2',order_id:'order-b',prediction_snapshot_id:'p2',created_at:'2026-12-23T12:00:00Z'}],predictions=[{id:'p1',channel_account_id:'s1',marketplace:'Shopee'},{id:'p2',channel_account_id:'s1',marketplace:'Shopee'}];
const r=shopeeReceivablesPanorama(rows,shops,reviews,predictions,'2026-12-23','2027-01-22');assert.equal(r.total.count,3);assert.equal(r.total.open,13001);assert.equal(r.overdue.open,1000);assert.equal(r.total.linked,1);assert.equal(r.pendingEconomic.open,5001);assert.equal(r.byShop.find(x=>x.id==='s3').open,0);
const q=shopeeReceivablesPanorama(rows,shops,reviews,predictions,'2026-12-23','2027-01-22','s2');assert.equal(q.total.open,4001);assert.equal(q.total.linked,0);
const dup=shopeeReceivablesPanorama([...rows,{...rows[0],id:'fake-dup'}],shops,reviews,predictions,'2026-12-23','2027-01-22');assert.equal(dup.exceptions,2);assert.equal(dup.total.open,5001);
assert.throws(()=>shopeeReceivablesPanorama([...rows,rows[0]],shops,reviews,predictions,'2026-12-23','2027-01-22'),/duplicado/);
console.log('Focused test passed: forecast, exact cents, overdue, shop isolation, linked prediction and duplicates.');

const allocatedReadback=shopeeReceivablesPanorama([base('pilot','s1','2027-01-09','15.6100000000000000','15.6100000000000000')],shops,[],[],'2026-12-29','2027-01-22');
assert.equal(allocatedReadback.journeyRows.length,1);
assert.equal(allocatedReadback.journeyRows[0].paid,1561);
assert.equal(allocatedReadback.journeyRows[0].open,0);
const fractionalReadback=shopeeReceivablesPanorama([base('pilot','s1','2027-01-09','15.6100000000000001','15.61')],shops,[],[],'2026-12-29','2027-01-22');
assert.equal(fractionalReadback.exceptions,1);
