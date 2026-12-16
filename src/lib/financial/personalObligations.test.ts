import test from 'node:test';
import assert from 'node:assert/strict';
import {manualObligationArgs,submitManualObligation,summarizeObligations,type ManualInput,type ObligationRow} from './personalObligations.ts';
const input:ManualInput={type:'pagar',description:' Internet ',value:'45,90',due:'2026-12-20',account:null,category:null};
test('manual obligation reuses the exact scoped RPC, SDK receiver and request',async()=>{
 const client={rpc(name:string,args:Record<string,unknown>){assert.equal(this,client);assert.equal(name,'fin_mc_record_manual_obligation_v1');assert.deepEqual(args,{p_context:'personal-a',p_request:'request-a',p_type:'pagar',p_description:'Internet',p_value:'45.90',p_due:'2026-12-20',p_account:null,p_category:null});return Promise.resolve({data:{context_id:'personal-a',entry_id:'entry-a',replayed:false},error:null});}};
 assert.deepEqual(await submitManualObligation(client,'personal-a','request-a',input),{id:'entry-a',replayed:false});
});
test('invalid values and cross-context receipt are rejected',async()=>{
 for(const value of ['0','-1','1.001','NaN'])assert.throws(()=>manualObligationArgs({...input,value}));
 await assert.rejects(submitManualObligation({rpc:async()=>({data:{context_id:'other',entry_id:'x',replayed:false},error:null})},'personal-a','r',input));
});
const row:ObligationRow={id:'a',context_id:'personal-a',description:'Example',type:'pagar',value:'100.00',value_paid:'25.00',value_supplier_credit:'5',value_historical_settlement:'10',due_date:'2026-12-10',account_id:null,category_id:null,lifecycle_status:'active'};
test('reuses open principal logic and separates settled and overdue',()=>{
 const r=summarizeObligations([row,{...row,id:'b',value:'20',value_paid:'20',value_supplier_credit:'0',value_historical_settlement:'0'}],'personal-a','pagar','2026-12-16');
 assert.equal(r.remaining,60);assert.equal(r.rows[0].status,'Vencido');assert.equal(r.rows[1].status,'Liquidado');assert.equal(r.rows[1].remaining,0);
 assert.throws(()=>summarizeObligations([{...row,context_id:'other'}],'personal-a','pagar','2026-12-16'));
});
