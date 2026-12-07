import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeFinancialIntegrity ,previewMovementRectification,isManualDeletionCandidate,prepareIntegrityEvidence} from './integrityDiagnostics.ts';
const entry = (id: string, value: string, paid: string, order_id: string | null = null, type = 'receber', is_conciliated = false) => ({id,type,description:id,order_id,value,value_paid:paid,lifecycle_status:'active',is_conciliated});
const movement = (id: string, entry_id: string, value: string, account_id = 'a') => ({id,entry_id,value,account_id});
const account = (current_balance: string) => ({id:'a',name:'Caixa',initial_balance:'0',current_balance});
test('preserves decimal traces beyond Number precision and distinguishes residues from cents',()=>{
 const r=analyzeFinancialIntegrity([entry('e','372.000000000000024','372')],[movement('m','e','372')],[account('372')],[]);
 const e=r.entryFindings[0]; assert.equal(e.residual,'0.000000000000024'); assert.equal(e.subcentOpen,true); assert.equal(e.economic,false); assert.equal(e.paidMismatch,false); assert.equal(r.accountFindings[0].hasDifference,false);
});
test('real commercial divergence and conciliated record require individual review',()=>{
 const r=analyzeFinancialIntegrity([entry('e','131','130.999999999999990905','o','receber',true)],[movement('m','e','130.999999999999990905')],[account('131')],[{id:'o',order_number:'PED',total_value:'1.78'}]);
 assert.equal(r.entryFindings[0].economic,true);assert.equal(r.entryFindings[0].requiresReview,true);assert.equal(r.accountFindings[0].monetaryDifference,'0.00');
});
test('signed cash reconstruction and movement mismatch',()=>{
 const r=analyzeFinancialIntegrity([entry('in','20','20'),entry('out','9','9',null,'pagar')],[movement('m','in','20'),movement('n','out','8')],[account('15')],[]);
 assert.equal(r.accountFindings[0].expected,'12'); assert.equal(r.accountFindings[0].difference,'3'); assert.equal(r.entryFindings[0].paidMismatch,true);
});
test('unknown links and malformed numerics do not yield silently trusted totals',()=>{
 const r=analyzeFinancialIntegrity([], [movement('m','unknown','10')],[account('10')],[]);assert.equal(r.unknownMovementLinks,1);
 assert.throws(()=>analyzeFinancialIntegrity([entry('e','NaN','0')],[],[],[]));
});
test('logistics payable does not compare with commercial revenue',()=>{
 const r=analyzeFinancialIntegrity([entry('e','25','0','o','pagar')],[],[],[{id:'o',order_number:'PED',total_value:'325'}]);assert.equal(r.entryFindings.length,0);
});
test('actual overpayment and subcent negative noise remain distinguishable',()=>{
 const r=analyzeFinancialIntegrity([entry('a','320','320.000000000000040'),entry('b','50','51')],[movement('m','a','320.000000000000040'),movement('n','b','51')],[account('371.000000000000040')],[]);
 assert.equal(r.entryFindings.find(e=>e.id==='a')?.economic,false);assert.equal(r.entryFindings.find(e=>e.id==='b')?.economic,true);
});

test('D1 preview preserves original value and separates signed cash delta from principal',()=>{
 const base={value:'1759.10',type:'pagar',lifecycle_status:'active',is_conciliated:false,account_id:'a',account_active:true};
 assert.deepEqual(previewMovementRectification(base,'1804,10'),{previous:'1759.10',corrected:'1804.10',movementDelta:'45.00',accountDelta:'-45.00'});
 assert.equal(previewMovementRectification({...base,type:'receber',value:'100.005'},'100.01').accountDelta,'0.005');
 assert.equal(previewMovementRectification({...base,value:'100.005'},'100.00').accountDelta,'0.005');
 for(const delta of [{is_conciliated:true},{lifecycle_status:'cancelled'},{account_id:null},{account_active:false}])assert.throws(()=>previewMovementRectification({...base,...delta},'1804.10'));
 for(const value of ['0','1759.10','-1','1.001','abc'])assert.throws(()=>previewMovementRectification(base,value));
});

test('only active unpaid unlinked manual obligation is a deletion candidate, before checking all relations',()=>{
 const e={lifecycle_status:'active',value_paid:'0.00',payment_date:null,is_conciliated:false,order_id:null,purchase_order_id:null,parent_entry_id:null,recurrence_series_id:null};
 assert.equal(isManualDeletionCandidate(e),true);
 for(const delta of [{value_paid:'0.001'},{value_paid:null},{value_paid:'bad'},{payment_date:'2026-11-30'},{is_conciliated:true},{is_conciliated:null},{lifecycle_status:'cancelled'},{order_id:'o'},{purchase_order_id:'p'},{parent_entry_id:'e'},{recurrence_series_id:'r'}])assert.equal(isManualDeletionCandidate({...e,...delta}),false);
});

test('material excess remains distinct from precision noise and exposes canceled origin and movement identity',()=>{
 const rows=[entry('a','1900','3900','o'),entry('b','40','80',null,'pagar'),entry('c','320','320.000000000000040')];
 const movements=[{...movement('m1','a','2000'),account_id:null,movement_date:'2026-01-14'},{...movement('m2','a','1900'),account_id:null,movement_date:'2026-01-19'}, {...movement('m3','b','40'),notes:'Pagamento fatura'},movement('m4','b','40','card'),movement('m5','c','320.000000000000040')];
 const r=analyzeFinancialIntegrity(rows,movements,[account('0'),{...account('0'),id:'card',name:'Cartão'}],[{id:'o',order_number:'PED',total_value:'3900',status:'cancelado'}]);
 const a=r.entryFindings.find(e=>e.id==='a')!,b=r.entryFindings.find(e=>e.id==='b')!,c=r.entryFindings.find(e=>e.id==='c')!;
 assert.equal(a.materialAbove,true);assert.equal(a.cancelledOrderWithMovement,true);assert.equal(a.missingAccount,2);assert.equal(a.trace[0].movement_date,'2026-01-14');assert.equal(a.trace[1].id,'m2');assert.equal(a.paidMismatch,false);
 assert.equal(b.materialAbove,true);assert.equal(b.trace[1].accountName,'Cartão');assert.equal(b.trace[0].notes,'Pagamento fatura');assert.equal(b.requiresReview,true);
 assert.equal(c.materialAbove,false);
});
test('canceled order with an otherwise consistent paid active obligation requires review',()=>{
 const r=analyzeFinancialIntegrity([entry('e','100','100','o')],[movement('m','e','100')],[account('100')],[{id:'o',order_number:'PED',total_value:'100',status:'cancelado'}]);
 assert.equal(r.entryFindings.length,1);assert.equal(r.entryFindings[0].cancelledOrderWithMovement,true);assert.equal(r.entryFindings[0].requiresReview,true);assert.equal(r.entryFindings[0].materialAbove,false);
});

test('P05 evidence handoff preserves complete movement references, exact values and no inferred decision',()=>{
 const r=analyzeFinancialIntegrity([entry('e','40','80',null,'pagar')],[{...movement('m1','e','40'),movement_date:'2026-11-12'}, {...movement('m2','e','40'),account_id:null}],[account('40')],[]);
 const out=prepareIntegrityEvidence(r.entryFindings[0],'02/12/2026');
 assert.match(out.text,/Valor registrado: 40/);assert.match(out.text,/Pago registrado: 80/);assert.match(out.text,/Diferença exata: -40/);assert.match(out.text,/m1 \| 2026-11-12/);assert.match(out.text,/m2 \| Data não informada \| Conta não identificada/);assert.match(out.text,/não presumir estorno/);assert.match(out.text,/sem comprovação documental/);
});
test('P05 subcent evidence preserves exact residual and requires documentary review',()=>{
 const r=analyzeFinancialIntegrity([entry('e','372.000000000000024','372')],[movement('m','e','372')],[account('372')],[]);
 const out=prepareIntegrityEvidence(r.entryFindings[0],'fixture');assert.match(out.text,/0\.000000000000024/);assert.match(out.text,/não arredondar o histórico/);
});


test('historical settlement preserves opening cash but fully reconciles the obligation',()=>{
 const a={...account('1383.60'),initial_balance:'109.11',balance_opening_date:'2026-12-03'};
 const r=analyzeFinancialIntegrity([entry('historical','337.53','337.53',null,'pagar'),entry('current','1274.49','1274.49')],[{...movement('h','historical','337.53'),movement_date:'2026-11-12'},{...movement('c','current','1274.49'),movement_date:'2026-12-07'}],[a],[]);
 assert.equal(r.entryFindings.length,0);assert.equal(r.accountFindings[0].hasDifference,false);assert.equal(r.accountFindings[0].expected,'1383.60');
 const legacy=analyzeFinancialIntegrity([entry('h','337.53','337.53',null,'pagar')],[{...movement('h','h','337.53'),movement_date:'2026-11-12'}],[{...account('-337.53'),balance_opening_date:null}],[]);
 assert.equal(legacy.accountFindings[0].hasDifference,false);
 const boundary=analyzeFinancialIntegrity([entry('b','5','5',null,'pagar')],[{...movement('b','b','5'),movement_date:'2026-12-03'}],[{...account('104.11'),initial_balance:'109.11',balance_opening_date:'2026-12-03'}],[]);
 assert.equal(boundary.accountFindings[0].hasDifference,false);
});
