import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizePersonalCash,validatePersonalEconomicTotals,type CashMovement} from './personalPeriodFlow.ts';
const ctx='personal-a',from='2026-09-15',to='2026-12-15';
const fact=(id:string,value:string,type='pagar',accountType='banco'):CashMovement=>({id,context_id:ctx,movement_date:'2026-11-25',value,entry:{context_id:ctx,type,description:id},account:{context_id:ctx,type:accountType,name:'Itaú'}});
test('reconciles six observed example movements without counting card purchases as cash',()=>{
 const rows=[fact('1','0.01','receber'),fact('2','0.01','receber'),fact('3','50'),fact('4','8'),fact('5','64.21'),fact('6','8.47'),fact('card','300','pagar','cartao')];
 const r=summarizePersonalCash(rows,ctx,from,to);assert.equal(r.incoming,2);assert.equal(r.outgoing,13068);assert.equal(r.net,-13066);assert.equal(r.movements.length,6);
});
test('keeps both sides of a cash transfer in gross flows',()=>{const r=summarizePersonalCash([fact('a','10'),fact('b','10','receber')],ctx,from,to);assert.equal(r.incoming,1000);assert.equal(r.outgoing,1000);assert.equal(r.net,0);});
test('rejects mixed context, missing joins, duplicate and fractional cents',()=>{
 const x=fact('a','1');for(const rows of [[{...x,context_id:'other'}],[{...x,entry:null}],[{...x,account:{...x.account!,context_id:'other'}}],[x,x],[fact('b','1.001')]])assert.throws(()=>summarizePersonalCash(rows,ctx,from,to));
});
test('economic result requires exact scope and period',()=>{const data={contract:'fin-mc-economic-competence-v1',context_id:ctx,from,to,income:'0.02',expense:'130.68',count:6};assert.deepEqual(validatePersonalEconomicTotals(data,ctx,from,to),{income:0.02,expense:130.68,count:6});assert.throws(()=>validatePersonalEconomicTotals(data,'other',from,to));});
