import test from 'node:test';
import assert from 'node:assert/strict';
import {buildUnverifiedStatementPreview,buildLegacyStatementComparison,movementMetadataMissing} from './statementPreview.ts';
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

test('legacy comparison shows exact observed movements without making any line eligible',()=>{
 const r={id:'r',date:'2026-11-30',description:'Crédito',type:'entrada' as const,value:12.34,hash:'hash'};
 const m={id:'m',account_id:'bank',movement_date:r.date,value:'12.34',entry:{type:'receber',lifecycle_status:'active'}};
 const compare=(ms:typeof m[])=>buildLegacyStatementComparison([r],[],ms,'bank')[0].evidence;
 assert.match(compare([m]),/^1 movimento/);
 assert.match(compare([{...m,value:'12.3400'}]),/^1 movimento/);
 assert.match(compare([{...m,value:'12.345'}]),/^Sem movimento/);
 assert.match(compare([{...m,account_id:'other'}]),/^Sem movimento/);
 assert.match(compare([{...m,movement_date:'2026-11-29'}]),/^Sem movimento/);
 assert.match(compare([{...m,entry:{...m.entry,type:'pagar'}}]),/^Sem movimento/);
 assert.match(buildLegacyStatementComparison([r],[{id:'e',import_hash:r.hash}],[m],'bank')[0].evidence,/Identificador encontrado/);
 assert.match(buildLegacyStatementComparison([r,{...r,id:'r2'}],[],[m],'bank')[0].evidence,/repetido/);
 const p=buildUnverifiedStatementPreview([r],'Somente leitura',300,buildLegacyStatementComparison([r],[],[m],'bank'));
 assert.equal(p.comparison?.length,1);assert.ok(!('hash' in p.lines[0]));assert.ok(!('selected' in p.lines[0]));
});
test('only explicit missing metadata error enables legacy comparison',()=>{
 assert.equal(movementMetadataMissing({code:'42703',message:'column financial_movements.import_hash does not exist'}),true);
 assert.equal(movementMetadataMissing({code:'42501',message:'permission denied import_hash'}),false);
 assert.equal(movementMetadataMissing({code:'42703',message:'column account_id does not exist'}),false);
 assert.equal(movementMetadataMissing(null),false);
});
