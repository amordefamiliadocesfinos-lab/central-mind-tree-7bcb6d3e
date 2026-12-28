import assert from 'node:assert/strict';
import {summarizeShopBankCredits} from './shopeeShopBankCredits.ts';

const from='2026-12-14',to='2026-12-28';
const mov={id:'m1',entry_id:'e1',account_id:'account1',value:'1773.65',movement_date:'2026-12-23',import_hash:null,import_external_id:'FITID1',import_source:'extrato_arquivo',imported_at:'2026-12-28T19:24:39Z',account:{type:'banco',name:'PagBank Viviane'},entry:{channel_account_id:'viviane',type:'receber',lifecycle_status:'active',sales_channel:'shopee',order_id:null,value:'1773.65',value_paid:'1773.65',value_supplier_credit:'0.00',value_historical_settlement:'0.00'}};
const id=m=>({id:m.id,entry_id:m.entry_id,account_id:m.account_id,import_hash:m.import_hash,import_external_id:m.import_external_id});
const run=(moves,identities=moves.map(id))=>summarizeShopBankCredits(['viviane','priscila','adao'],moves,identities,from,to);
const other={...mov,id:'m2',entry_id:'e2',account_id:'account2',value:'266.96',entry:{...mov.entry,channel_account_id:'priscila',value:'266.96',value_paid:'266.96'}};
const valid=run([mov,other],[id(mov),id(other),id(mov)]);
assert.equal(valid.viviane.cents,177365);assert.equal(valid.priscila.cents,26696);assert.equal(valid.adao.cents,0);assert.equal(valid.viviane.credits[0].date,'2026-12-23');
assert.equal(valid.viviane.credits.length,1);
console.log('PASS: existing external bank ID, different shops/accounts, same ID across accounts, no automatic allocation.');
for(const m of [{...mov,entry:{...mov.entry,order_id:'existing-order'}},{...mov,entry:{...mov.entry,lifecycle_status:'cancelled'}},{...mov,entry:{...mov.entry,value_paid:'100.00'}},{...mov,entry:{...mov.entry,value_historical_settlement:'1.00'}},{...mov,account:{...mov.account,type:'carteira'}},{...mov,import_external_id:null},{...mov,import_source:null},{...mov,movement_date:'2026-12-13'},{...mov,import_hash:'bad'}]){
 const r=run([m]);assert.equal(r.viviane.cents,0);assert.equal(r.viviane.review,1);
}
assert.equal(run([mov],[id(mov),{...id(mov),id:'duplicate-other-date',entry_id:'another'}]).viviane.cents,0);
assert.equal(run([mov],[id(mov),{...id(mov),id:'other-entry-movement',import_external_id:'OTHER'}]).viviane.cents,0);
assert.equal(run([mov,mov]).viviane.cents,0);
assert.equal(run([mov],[]).viviane.cents,0);
assert.throws(()=>run([mov],[id(mov),{...id(mov),entry_id:'changed'}]));
const hash={...mov,import_external_id:null,import_hash:'a'.repeat(64)};
assert.equal(run([hash]).viviane.cents,177365);
assert.equal(run([hash],[id(hash),{...id(hash),id:'dup',entry_id:'another'}]).viviane.cents,0);
console.log('PASS: excludes allocated, partial, cancelled, non-bank, missing identity, duplicate import and duplicate entry; valid hash preserved.');
