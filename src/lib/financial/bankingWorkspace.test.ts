import test from 'node:test';
import assert from 'node:assert/strict';
import { bankingDestination, bankingView, cashPosition, statementOrigin, transferSource } from './bankingWorkspace.ts';
import { businessDestination } from './businessWorkspace.ts';

const accounts = [
  {id:'a',name:'Banco',type:'banco',current_balance:-13.09,is_active:true},
  {id:'b',name:'Caixa',type:'caixa',current_balance:17.14,is_active:true},
  {id:'c',name:'Crédito',type:'cartao',current_balance:9000,is_active:true},
  {id:'d',name:'Antiga',type:'banco',current_balance:550,is_active:false},
];

test('only active cash and bank balances enter the position, including negative balances',()=>{
  const position = cashPosition(accounts);
  assert.equal(position.total,4.05);
  assert.equal(position.banks,-13.09);
  assert.equal(position.cash,17.14);
  assert.equal(cashPosition([accounts[2]]).total,null);
  assert.equal(cashPosition([{...accounts[1],current_balance:0}]).total,0);
  assert.equal(cashPosition([accounts[0],{...accounts[1],current_balance:null}]).total,null);
});

test('a statement carries the exact active account, never another shop or a fallback card',()=>{
  assert.deepEqual(statementOrigin(accounts,'c'),{origin:'cartao',accountId:'c'});
  assert.deepEqual(statementOrigin(accounts,'a'),{origin:'banco',accountId:'a'});
  assert.equal(transferSource(accounts,'b'),'b');
  assert.equal(transferSource(accounts,'a'),'a');
  for(const id of ['d','missing','all','']) {
    assert.equal(statementOrigin(accounts,id).accountId,'');
    assert.equal(transferSource(accounts,id),'');
  }
  assert.equal(transferSource(accounts,'c'),'');
  assert.equal(transferSource([{...accounts[0],type:'outro'}],'a'),'');
});

test('banking panels work with browser history and do not leak into channels',()=>{
  const start = new URLSearchParams('canal=shopee&tab=canais&foo=1');
  const card = bankingDestination(start,'cartoes');
  const ledger = bankingDestination(card,'extrato');
  assert.equal(bankingView(card),'cartoes');
  assert.equal(bankingView(ledger),'extrato');
  assert.equal(card.has('canal'),false);
  assert.equal(bankingView(new URLSearchParams('tab=contas&painel=__proto__')),'saldos');
  assert.equal(bankingDestination(ledger,'saldos').has('painel'),false);
  const next = businessDestination(ledger,'canais','mercado_livre');
  assert.equal(next.has('painel'),false);
  assert.equal(next.get('foo'),'1');
  assert.equal(start.get('canal'),'shopee');
});
