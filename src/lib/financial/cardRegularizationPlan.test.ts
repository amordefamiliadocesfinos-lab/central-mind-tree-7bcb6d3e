import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCardRegularizationPlan,type ExistingObligation,type RegularizationLine} from './cardRegularizationPlan.ts';
const due='2028-03-17',card='card';
const line=(patch:Partial<RegularizationLine>={}):RegularizationLine=>({hash:'x',description:'Fixture manual fuel',date:'2028-02-10',type:'saida',amount:4000,status:'not_found',...patch});
const entry=(patch:Partial<ExistingObligation>={}):ExistingObligation=>({id:'manual',description:'Fixture manual fuel',value:'40.00',account_id:card,due_date:due,category_id:'expense',purchase_order_id:null,order_id:null,import_hash:null,import_source:null,value_paid:'0.00',payment_date:null,is_conciliated:false,lifecycle_status:'active',type:'pagar',...patch});
test('recognize existing manual due date far from transaction without authorizing a link',()=>{
 const [p]=buildCardRegularizationPlan([line()],[entry()],card,due);
 assert.equal(p.kind,'manual_candidate');assert.equal(p.candidates[0].id,'manual');
});
test('duplicate candidates require review, foreign cards and paid entries excluded',()=>{
 assert.equal(buildCardRegularizationPlan([line()],[entry(),entry({id:'duplicate'})],card,due)[0].kind,'review');
 assert.equal(buildCardRegularizationPlan([line()],[entry({account_id:'other'}),entry({value_paid:40})],card,due)[0].kind,'unmatched');
});
test('same amount unassigned purchase is candidate only, not automatically linked',()=>{
 const [p]=buildCardRegularizationPlan([line()],[entry({account_id:null,purchase_order_id:'purchase',description:'Existing supplier installment'})],card,due);
 assert.equal(p.kind,'review');assert.equal(p.candidates[0].purchase_order_id,'purchase');
});
test('open exact matches get due-date suggestion; settled or repeated identities do not',()=>{
 const lines=[line({hash:'a',status:'found',dueDate:'2028-02-10',paid:0}),line({hash:'b',status:'found',dueDate:'2028-02-10',paid:4000}),line({hash:'c',status:'found',dueDate:due,paid:0}),line({hash:'d'}),line({hash:'d'}),line({hash:'pay',type:'entrada'})];
 assert.deepEqual(buildCardRegularizationPlan(lines,[],card,due).map(p=>p.kind),['date','review','matched','review','review']);
});
test('requires explicit valid due date and never proposes date before purchase',()=>{
 assert.throws(()=>buildCardRegularizationPlan([line()],[],card,'2028-02-30'));
 assert.equal(buildCardRegularizationPlan([line()],[],card,'2028-01-17')[0].kind,'review');
});

test('compra existente com vencimento divergente permanece candidata, sem vínculo automático',()=>{
 const [p]=buildCardRegularizationPlan([line()],[entry({id:'purchase',purchase_order_id:'pc',account_id:null,due_date:'2028-03-10'}),entry({id:'remote',purchase_order_id:'other',due_date:'2028-06-10'})],card,due);
 assert.equal(p.kind,'review');assert.deepEqual(p.candidates.map(e=>e.id),['purchase']);
});
