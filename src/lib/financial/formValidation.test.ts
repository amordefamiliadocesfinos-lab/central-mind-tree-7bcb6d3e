import test from 'node:test';
import assert from 'node:assert/strict';
import {validateEntryFields,financialOperationError} from './formValidation.ts';
test('validates desktop and mobile amounts without rounding historical protected values',()=>{
 assert.equal(validateEntryFields('Compra','15,25','2026-11-28').amount,15.25);
 assert.equal(validateEntryFields('Compra','15.25','2026-11-28').amount,15.25);
 for(const v of ['0','-1','1.234','1abc','1e2',''])assert.ok(validateEntryFields('Compra',v,'2026-11-28').error);
 assert.equal(validateEntryFields('Compra','15.123','2026-11-28',15.123).amount,15.123);
 assert.ok(validateEntryFields(' ','15','2026-11-28').error);
 assert.ok(validateEntryFields('Compra','15','').error);
});
test('preserves backend message and warns against blind retry',()=>{assert.match(financialOperationError({message:'Falha na baixa'}),/Falha na baixa.*Confira/);});
