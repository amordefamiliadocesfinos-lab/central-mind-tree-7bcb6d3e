import {test} from 'node:test';
import assert from 'node:assert/strict';
import {supplierCredit,settledPrincipal,remainingPrincipal} from './supplierCredit.ts';
test('Ivoti: cash 962.20 plus supplier credit 509.40 closes principal',()=>{const e={value:1471.60,value_paid:962.20,value_supplier_credit:509.40};assert.equal(supplierCredit(e),509.40);assert.equal(settledPrincipal(e),1471.60);assert.equal(remainingPrincipal(e),0);assert.equal(e.value_paid,962.20);});
test('legacy historical precision remains unchanged',()=>{const e={value:454.975,value_paid:100};assert.equal(settledPrincipal(e),100);assert.equal(remainingPrincipal(e),354.975);});

test('Ivoti: exact amount before the first supplier credit',()=>{
 for(const e of [{value:1471.60,value_paid:962.20,value_supplier_credit:0},{value:'1471.60',value_paid:'962.20'}]){
  assert.equal(remainingPrincipal(e),509.40);
  assert.equal(JSON.stringify({p_value:remainingPrincipal(e)}),'{"p_value":509.4}');
 }
});

// Historical principal is settled without inventing cash or supplier credit.
test('quitação histórica preserva o pago em caixa',()=>{const e={value:1626.95,value_paid:0,value_historical_settlement:1626.95};assert.equal(settledPrincipal(e),1626.95);assert.equal(remainingPrincipal(e),0);assert.equal(e.value_paid,0);assert.throws(()=>settledPrincipal({...e,value_paid:1}));});
