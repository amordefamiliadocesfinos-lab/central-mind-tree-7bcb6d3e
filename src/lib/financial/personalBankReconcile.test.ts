import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBankPreview} from './personalBankImport.ts';
import {reconciliationTargets,validateReconcileReceipt,verifyReconciledMovement,type ReconcileEntry,type ReconcileMovement} from './personalBankReconcile.ts';
const row=parseBankPreview('id;data;descricao;valor\nx;2026-12-01;Mercado;-50,00','csv').rows[0];
const e=(p:Partial<ReconcileEntry>={}):ReconcileEntry=>({id:'e',context_id:'ctx',account_id:'acct',type:'pagar',description:'Mercado',due_date:'2026-12-01',value:'100',value_paid:'0',lifecycle_status:'active',is_conciliated:false,import_source:null,value_supplier_credit:'0',value_historical_settlement:'0',order_id:null,purchase_order_id:null,external_freight_purchase_order_id:null,...p});
const m=(p:Partial<ReconcileMovement>={}):ReconcileMovement=>({id:'m',context_id:'ctx',account_id:'acct',entry_id:'e',movement_date:'2026-12-01',value:'50',import_hash:null,import_external_id:null,...p});
test('prioriza movimento existente sem propor uma segunda baixa',()=>{
 const t=reconciliationTargets('ctx','acct',row,[e({value_paid:'50'}),e({id:'other'})],[m()]);
 assert.equal(t.length,1);assert.equal(t[0].mode,'movement');assert.equal(t[0].id,'m');
 assert.deepEqual(reconciliationTargets('ctx','acct',row,[e(),e({id:'other'})],[m({import_hash:'a'.repeat(64)})]),[]);
});
test('obrigação existente admite baixa parcial e respeita contexto, tipo, conta, prazo e créditos',()=>{
 const t=reconciliationTargets('ctx','acct',row,[e({id:'valid',value_paid:'20'}),e({id:'foreign',context_id:'other'}),e({id:'wrong',type:'receber'}),e({id:'account',account_id:'other'}),e({id:'far',due_date:'2026-11-20'}),e({id:'small',value_paid:'70'}),e({id:'credit',value_supplier_credit:'10'}),e({id:'card',import_source:'extrato_cartao'}),e({id:'closed',is_conciliated:true})],[]);
 assert.deepEqual(t.map(x=>[x.mode,x.id,x.amount]),[['entry','valid',8000]]);
});
test('pagamento de cartão permanece reservado',()=>{
 const card={...row,review:'card' as const};
 assert.deepEqual(reconciliationTargets('ctx','acct',card,[e()],[m()]),[]);
});
test('recibo diferencia evidência sem alteração e baixa de obrigação',()=>{
 const mt=reconciliationTargets('ctx','acct',row,[e()],[m()])[0];
 const et=reconciliationTargets('ctx','acct',row,[e()],[])[0];
 const receipt={contract:'fin-mc-reconcile-v1',entry_id:'e',movement_id:'m',replayed:false,balance_before:'100',balance_after:'100'};
 assert.equal(validateReconcileReceipt(receipt,mt,row).balance,10000);
 assert.throws(()=>validateReconcileReceipt({...receipt,balance_after:'50'},mt,row));
 assert.equal(validateReconcileReceipt({...receipt,balance_after:'50'},et,row).balance,5000);
 assert.throws(()=>validateReconcileReceipt(receipt,et,row));
 assert.throws(()=>validateReconcileReceipt({...receipt,entry_id:'other'},et,row));
 assert.equal(validateReconcileReceipt({...receipt,replayed:true,balance_before:undefined},mt,row).replayed,true);
});
test('contraprova verifica contexto, conta, identidade, data, valor e hash',()=>{
 const target=reconciliationTargets('ctx','acct',row,[e()],[m()])[0];
 const receipt=validateReconcileReceipt({contract:'fin-mc-reconcile-v1',entry_id:'e',movement_id:'m',replayed:false,balance_before:'100',balance_after:'100'},target,row);
 const movement=m({import_external_id:row.fact.external_id,import_hash:'a'.repeat(64)});
 assert.doesNotThrow(()=>verifyReconciledMovement(movement,'ctx','acct',row,receipt));
 for(const change of [{context_id:'other'},{account_id:'other'},{entry_id:'other'},{value:'51'},{movement_date:'2026-12-02'},{import_external_id:'other'},{import_hash:null}])assert.throws(()=>verifyReconciledMovement({...movement,...change},'ctx','acct',row,receipt));
});
