import test from 'node:test';import assert from 'node:assert/strict';import {canReadFinancialSummary,validateDuePeriod,summarizeDuePeriod} from './dueSummary.ts';
test('preserves enterprise shell boundary and denies scoped/production/inactive/missing profiles',()=>{
 const p={is_active:true,access_model:'legacy',role:'Administrador'};
 assert.equal(canReadFinancialSummary(p),true);
 for(const profile of [null,{...p,is_active:false},{...p,access_model:'scoped'},{...p,access_model:null},{...p,role:' produção '}])assert.equal(canReadFinancialSummary(profile),false);
});
test('due summary preserves existing keys, separate open amounts and precise source values',()=>{
 const a=summarizeDuePeriod([{id:'a',type:'receber',value:'100.005',value_paid:'40.002',due_date:'2026-11-01'},{id:'b',type:'pagar',value:'50',value_paid:'60',due_date:'2026-11-30'}],'2026-11-01','2026-11-30');
 assert.equal(a.receber_total,100.005);assert.equal(a.receber_pago,40.002);assert.equal(a.receber_aberto,60.003);assert.equal(a.pagar_aberto,0);assert.equal(a.obrigacoes_pagamento_excedente,1);assert.equal(a.count,2);assert.equal(a.base_temporal,'due_date');
});
test('invalid dates and incompatible rows are errors, not zero summaries',()=>{
 for(const [from,to] of [['2026-02-30','2026-03-01'],['2026-12-01','2026-11-01'],['bad','2026-11-01']])assert.throws(()=>validateDuePeriod(from,to));
 const row={id:'a',type:'receber',value:'10',value_paid:'0',due_date:'2026-11-01'};
 assert.throws(()=>summarizeDuePeriod([row,row],'2026-11-01','2026-11-30'));
 assert.throws(()=>summarizeDuePeriod([{...row,value:'bad'}],'2026-11-01','2026-11-30'));
});

test('compensated supplier payable has zero open principal, preserves actual paid cash',()=>{const s=summarizeDuePeriod([{id:'ivoti',type:'pagar',value:'1471.60',value_paid:'962.20',value_supplier_credit:'509.40',due_date:'2026-12-08'}],'2026-12-01','2026-12-31');assert.equal(s.pagar_pago,962.20);assert.equal(s.pagar_credito_fornecedor,509.40);assert.equal(s.pagar_aberto,0);});

test('historical settlement removes open principal without changing cash paid',()=>{const s=summarizeDuePeriod([{id:'historical',type:'pagar',value:'528.88',value_paid:'0',value_historical_settlement:'528.88',due_date:'2026-11-17'}],'2026-11-01','2026-11-30');assert.equal(s.pagar_pago,0);assert.equal(s.pagar_aberto,0);assert.equal(s.pagar_quitacao_historica,528.88);});
