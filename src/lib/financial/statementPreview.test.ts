import test from 'node:test';
import assert from 'node:assert/strict';
import {buildUnverifiedStatementPreview} from './statementPreview.ts';
const row={id:'r1',date:'2026-11-30',description:'Crédito',type:'entrada' as const,value:12.345,selected:true,hash:'private-hash',candidateEntry:{id:'x'}};
test('unverified preview preserves extracted precision and strips import controls',()=>{
 const p=buildUnverifiedStatementPreview([row],'Conferência indisponível');
 assert.deepEqual(p.lines,[{id:'r1',date:'2026-11-30',description:'Crédito',type:'entrada',value:12.345}]);
 assert.equal(p.count,1);
 assert.equal(p.reason,'Conferência indisponível');
});
test('preview discloses truncation through source count',()=>{
 const rows=Array.from({length:301},(_,i)=>({...row,id:String(i)}));
 const p=buildUnverifiedStatementPreview(rows,'');
 assert.equal(p.count,301);assert.equal(p.lines.length,300);assert.ok(p.reason);
});
