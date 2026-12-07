import test from 'node:test';
import assert from 'node:assert/strict';
import { commercialAccountLabel, commercialCashAccounts } from './commercialAccounts.ts';
const accounts = [{id:'b',name:'Nubank PJ',type:'banco'},{id:'c',name:'Nubank CNPJ',type:'cartao'},{id:'x',name:'Caixa Físico',type:'caixa'},{id:'u',name:'Outro',type:'unknown'}];
test('commercial cash selectors accept bank and cash only',()=>assert.deepEqual(commercialCashAccounts(accounts).map(a=>a.id),['b','x']));
test('account labels identify kind without changing id or stored name',()=>{assert.equal(commercialAccountLabel(accounts[0]),'Banco — Nubank PJ');assert.equal(commercialAccountLabel(accounts[1]),'Cartão de crédito — Nubank CNPJ');assert.equal(commercialAccountLabel(accounts[2]),'Caixa Físico');assert.equal(accounts[0].name,'Nubank PJ');});
