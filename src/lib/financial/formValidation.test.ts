import test from 'node:test';
import assert from 'node:assert/strict';
import {validateEntryFields,financialOperationError,canEditPurchaseDueDate} from './formValidation.ts';
test('validates desktop and mobile amounts without rounding historical protected values',()=>{
 assert.equal(validateEntryFields('Compra','15,25','2026-11-28').amount,15.25);
 assert.equal(validateEntryFields('Compra','15.25','2026-11-28').amount,15.25);
 for(const v of ['0','-1','1.234','1abc','1e2',''])assert.ok(validateEntryFields('Compra',v,'2026-11-28').error);
 assert.equal(validateEntryFields('Compra','15.123','2026-11-28',15.123).amount,15.123);
 assert.ok(validateEntryFields(' ','15','2026-11-28').error);
 assert.ok(validateEntryFields('Compra','15','').error);
});
test('preserves backend message and warns against blind retry',()=>{assert.match(financialOperationError({message:'Falha na baixa'}),/Falha na baixa.*Confira/);});

test('allows due date correction for unpaid purchase installments only',()=>{
 const open={purchase_order_id:'purchase',type:'pagar',value_paid:0,is_conciliated:false};
 assert.equal(canEditPurchaseDueDate(undefined),true);
 assert.equal(canEditPurchaseDueDate(open),true);
 for(const change of [{value_paid:1},{value_supplier_credit:1},{payment_date:'2026-12-09'},{is_conciliated:true},{lifecycle_status:'cancelled'},{type:'receber'}])assert.equal(canEditPurchaseDueDate({...open,...change}),false);
});
