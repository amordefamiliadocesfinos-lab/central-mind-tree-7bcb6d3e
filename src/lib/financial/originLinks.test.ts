import test from 'node:test';
import assert from 'node:assert/strict';
import {financialOriginLinks} from './originLinks.ts';
test('links exact persisted origin and no inferred origin',()=>{assert.deepEqual(financialOriginLinks({}),[]);assert.equal(financialOriginLinks({order_id:'a'})[0].to,'/operacoes?tab=orders&orderId=a');assert.equal(financialOriginLinks({purchase_order_id:'b'})[0].to,'/operacoes?tab=purchases&purchaseId=b');assert.equal(financialOriginLinks({production_origin:{closing_id:'c'}})[0].to,'/operacoes?tab=production&closingId=c');assert.equal(financialOriginLinks({contact_id:'d'})[0].to,'/contatos?contact=d');});
