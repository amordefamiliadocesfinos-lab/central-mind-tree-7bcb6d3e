import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePersonalContexts,defaultPersonalContextId} from './personalContextCatalog.ts';
const valid={id:'10000000-0000-4000-8000-000000000002',name:'Pessoal',model:'personal',policy:'standard',active:true};
test('empty authorized catalog is not an account or balance',()=>{assert.deepEqual(validatePersonalContexts([],0),[]);});
test('valid personal context and explicit multiple contexts',()=>{assert.deepEqual(validatePersonalContexts([valid],1),[valid]);assert.equal(validatePersonalContexts([valid,{...valid,id:'10000000-0000-4000-8000-000000000003'}],2).length,2);});
test('reject wrong model, G3, inactive, duplicate, malformed and incomplete results',()=>{
 for(const rows of [[{...valid,model:'business'}],[{...valid,model:'family'}],[{...valid,policy:'g3'}],[{...valid,active:false}],[valid,valid],[{...valid,id:'bad'}],[null]])assert.throws(()=>validatePersonalContexts(rows,rows.length));
 assert.throws(()=>validatePersonalContexts([valid],2));assert.throws(()=>validatePersonalContexts(null,0));
});

test('automatically select only the unique authorized personal context',()=>{
 const one=validatePersonalContexts([valid],1);
 assert.equal(defaultPersonalContextId(one),valid.id);
 assert.equal(defaultPersonalContextId(validatePersonalContexts([],0)),'');
 const two=validatePersonalContexts([valid,{...valid,id:'10000000-0000-4000-8000-000000000003'}],2);
 assert.equal(defaultPersonalContextId(two),'');
});
