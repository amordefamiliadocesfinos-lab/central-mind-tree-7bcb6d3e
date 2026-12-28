import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allocateMonthlyStructure,structuralExpensePool,classifyStructuralLoss,directRevenue,moneyCents,validateStructuralPolicy,B8_SALARY_CATEGORY,salaryCostReference,includeSalaryInStructure,type SalaryCostReference,type MonthlyExpense,type RevenueOrder} from './b8Monthly.ts';
const software='68202a84-20cd-403f-b1b8-b6ab872d5259',utility='d88f74e0-c672-499b-a943-02717d826c76';
const categories=[{id:software,name:'SOFTWARE',is_active:true},{id:utility,name:'Utilidades',is_active:true},{id:B8_SALARY_CATEGORY,name:'Salários',is_active:true}];
const policy={categoryIds:[software,utility],driver:'commercial_revenue' as const};
const period={start:'2026-12-01',end:'2027-01-01'};
const expense=(id:string,category_id:string,value:unknown,extra:Partial<MonthlyExpense>={}):MonthlyExpense=>({id,category_id,value,competence_date:'2026-12-10',due_date:'2026-12-15',order_id:null,purchase_order_id:null,external_freight_purchase_order_id:null,notes:null,...extra});
test('competence, source exclusion and salary anti-duplication',()=>{
 const entries=[expense('soft',software,'358.30'),expense('utility',utility,'125'),expense('missing',utility,'203.83',{competence_date:null}),expense('outside',software,'120',{competence_date:'2026-11-01'}),expense('payroll',B8_SALARY_CATEGORY,'4982.25000000000'),expense('salary-review',B8_SALARY_CATEGORY,'159'),expense('direct',software,'50',{order_id:'o'}),expense('linked',software,'70'),expense('route',utility,'90'),expense('transfer',utility,'50',{notes:'FIN-E3:transfer:ab'}),expense('purchase',utility,'25',{external_freight_purchase_order_id:'p'})];
 const salary=[{id:'payroll-link',financial_entry_id:'payroll',salary_attributed_value:'4982.25000000000'}];
 const res=structuralExpensePool(entries,categories,policy,new Set(['linked','route']),salary,period);
 assert.equal(res.total,48330);assert.equal(res.missingCompetence,20383);assert.equal(res.salaryAlreadyAttributed,498225);assert.equal(res.salaryAwaitingReview,15900);
 assert.equal(res.rows.find(x=>x.id==='outside')?.status,'outside');
 const selected=structuralExpensePool(entries,categories,{...policy,categoryIds:[...policy.categoryIds,B8_SALARY_CATEGORY]},new Set(['linked','route']),salary,period);
 assert.equal(selected.total,64230);
 assert.equal(selected.rows.find(x=>x.id==='payroll')?.status,'already_attributed');
});
test('partial salary link still excludes residual and over-allocation is detected',()=>{
 const expenses=[expense('s',B8_SALARY_CATEGORY,100),expense('e',software,50)];
 const p={...policy,categoryIds:[software,B8_SALARY_CATEGORY]};
 const r=structuralExpensePool(expenses,categories,p,new Set(),[{id:'x',financial_entry_id:'s',salary_attributed_value:60}],period);
 assert.equal(r.total,5000);assert.equal(r.salaryAwaitingReview,4000);
 assert.equal(structuralExpensePool(expenses,categories,p,new Set(),[{id:'x',financial_entry_id:'s',salary_attributed_value:110}],period).total,null);
});
const order=(id:string,revenueCents:number|null):RevenueOrder=>({id,reference:id,channel:'shopee',account:'a',revenueCents,source:'test'});
test('revenue proportion, exact cents, stable ordering and zero not assumed',()=>{
 const rows=[order('a',10000),order('b',30000),order('c',60000)];
 const r=allocateMonthlyStructure(10000,rows);assert.deepEqual(r.rows.map(x=>x.amountCents),[1000,3000,6000]);assert.equal(r.allocated,10000);assert.equal(r.pending,0);
 const cents=allocateMonthlyStructure(1,[order('b',100),order('a',100)]);assert.equal(cents.rows.find(x=>x.id==='a')?.amountCents,1);assert.equal(cents.allocated,1);
 const pending=allocateMonthlyStructure(48330,[...rows,order('unknown',null)]);assert.equal(pending.allocated,null);assert.equal(pending.pending,48330);assert.equal(pending.knownRevenue,100000);
 assert.equal(allocateMonthlyStructure(null,rows).allocated,null);
 assert.equal(allocateMonthlyStructure(100,[]).pending,100);
 assert.throws(()=>allocateMonthlyStructure(100,[order('a',100),order('a',10)]));
});
test('CRM commercial quantity not grams; explicit freight and discount',()=>{
 const o={sale_origin:'crm_inbox',total_value:80,shipping_amount:10,discount_amount:5};
 const items=[{quantity:1000,commercial_quantity:3,unit_price:25}];
 assert.equal(directRevenue(o,items),7000);
 assert.equal(directRevenue(o,[{...items[0],commercial_quantity:null}]),null);
 assert.equal(directRevenue({...o,sale_origin:'operacoes'},items),null);
 assert.equal(moneyCents('5141.2500000000000'),514125);assert.equal(moneyCents('0.001'),null);assert.equal(moneyCents(null),null);
 assert.equal(validateStructuralPolicy({...policy,categoryIds:[software,software]}),false);
});

test('explicit avaria without collection is not commercial revenue; conflict stays pending',()=>{
 const r={lifecycle_status:'cancelled',cancelled_reason:'Perda por avaria',value_paid:0};
 assert.equal(classifyStructuralLoss('pendente',[r],false),'no_charge');
 assert.equal(classifyStructuralLoss('pago',[r],false),'pending');
 assert.equal(classifyStructuralLoss('pendente',[r],true),'pending');
 assert.equal(classifyStructuralLoss('pendente',[r,{...r,lifecycle_status:'active'}],false),'pending');
 assert.equal(classifyStructuralLoss('pendente',[{...r,value_paid:10}],false),'pending');
 assert.equal(classifyStructuralLoss('pendente',[],false),'normal');
});

test('salary closure is not industrial attribution; fixed residual uses confirmed gross once',()=>{
 const fixed=(id:string,reference:number,extra:Partial<SalaryCostReference>={}):SalaryCostReference=>({closing_id:'h1',competence_start:'2026-12-01',contact_id:id,name:id,mode:'fixed',gross:'1500',settled_source:'1500',process_reference:String(reference),source_count:reference?2:0,conflict:false,...extra});
 const terms=[{contact_id:'a',contact_name:'A',revision:2,mode:'fixed',monthly_amount:'3000',effective_from:'2026-12-01'},{contact_id:'b',contact_name:'B',revision:1,mode:'fixed',monthly_amount:'3000',effective_from:'2026-12-01'}];
 const results=salaryCostReference([fixed('a',0),fixed('b',420),fixed('c',288.54,{mode:'production',gross:'288.54',settled_source:'288.54'})],terms,period);
 assert.equal(results.confirmedFixed,300000);assert.equal(results.operational,42000);assert.equal(results.structure,258000);assert.equal(results.production,28854);assert.equal(results.forecastTotal,600000);
 const expensePool=structuralExpensePool([expense('s',software,'483.30'),expense('salary',B8_SALARY_CATEGORY,'1500')],categories,policy,new Set(),[{id:'l',financial_entry_id:'salary',salary_attributed_value:1500}],period);
 assert.equal(includeSalaryInStructure(expensePool,results).total,306330);
 const over=salaryCostReference([fixed('a',1700)],terms,period);assert.equal(over.structure,0);assert.equal(over.operational,150000);assert.equal(over.excess,20000);
 const conflict=salaryCostReference([fixed('a',0,{settled_source:'1499'})],terms,period);assert.equal(conflict.pending,1);assert.equal(includeSalaryInStructure(expensePool,conflict).total,null);
 assert.throws(()=>salaryCostReference([fixed('a',0),fixed('a',0)],terms,period));
 const revised=salaryCostReference([], [...terms,{...terms[0],revision:3,effective_from:'2026-12-16',monthly_amount:3500}],period);assert.equal(revised.forecastTotal,null);
 assert.equal(salaryCostReference([],terms,period).forecastTotal,600000);
});
