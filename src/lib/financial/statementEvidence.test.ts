import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proposeEvidenceGroups,validEvidenceGroup,buildEvidencePayload,legacyEvidenceState,type EvidenceRow,type EvidenceMovement} from './statementEvidence.ts';
const account='bank';
const row=(id:string,value:number,type:'entrada'|'saida'='saida',date='2026-12-10',description='Pix'):EvidenceRow=>({id,hash:id,externalId:id,value,type,date,description,status:'duplicada'});
const mov=(id:string,value:number,type:'entrada'|'saida'='saida',date='2026-12-10',description='Registro'):EvidenceMovement=>({id,entryId:'origin-'+id,value:value.toFixed(2),type,date,description,accountId:account,eligible:true});
test('one bank receipt equals gross revenue less retained fee',()=>{
 const rs=[row('receipt',124.25,'entrada','2026-12-04')];
 const ms=[mov('gross',129.41,'entrada','2026-12-04'),mov('fee',5.16,'saida','2026-12-04')];
 const g=proposeEvidenceGroups(rs,ms,account);assert.equal(g.length,1);assert.equal(g[0].kind,'composite');assert.equal(buildEvidencePayload(g,account)[0].movement_ids.length,2);
});
test('one card payment equals twelve movements in the bank account',()=>{
 const values=[6.76,29.56,217.57,43.89,39.90,55,33.09,69,42.85,1.35,4.03,.23];
 const g=proposeEvidenceGroups([row('invoice',543.23)],values.map((v,i)=>mov('m'+i,v)),account);
 assert.equal(g.length,1);assert.equal(g[0].kind,'composite');assert.equal(g[0].movements.length,12);
});
test('17 repeated PIX are four sets without arbitrary individual pairing',()=>{
 const counts=[7,4,4,2],rs:EvidenceRow[]=[],ms:EvidenceMovement[]=[];
 counts.forEach((n,i)=>{for(let j=0;j<n;j++){const id=i+'-'+j,d='2026-12-'+String(8+i).padStart(2,'0');rs.push(row('r'+id,10,'saida',d));ms.push(mov('m'+id,10,'saida',d));}});
 const g=proposeEvidenceGroups(rs,ms,account);assert.equal(g.length,4);assert.ok(g.every(x=>x.kind==='repeated'));assert.equal(g.flatMap(x=>x.rows).length,17);assert.equal(g.flatMap(x=>x.movements).length,17);
 assert.equal(proposeEvidenceGroups(rs.slice(1),ms,account).flatMap(x=>x.rows).length,10);
});
test('reject reuse, mismatched totals, account, date and missing bank identifiers',()=>{
 const r=row('r',10),m=mov('m',10);
 assert.equal(validEvidenceGroup([r],[{...m,value:'9.99'}],account),false);
 assert.equal(validEvidenceGroup([r],[{...m,accountId:'other'}],account),false);
 assert.equal(validEvidenceGroup([r],[{...m,date:'2026-12-09'}],account),false);
 assert.equal(validEvidenceGroup([r,{...row('r2',10),externalId:undefined}],[m,mov('m2',10)],account),false);
 const g=proposeEvidenceGroups([r],[m],account);assert.throws(()=>buildEvidencePayload([...g,...g],account));
 assert.equal(proposeEvidenceGroups([r],[{...m,eligible:false}],account).length,0);
});
test('two exact movements from the same parent obligation remain distinct',()=>{
 const rs=[row('a',1335),row('b',119.20)],ms=[{...mov('a',1335),entryId:'purchase'},{...mov('b',119.20),entryId:'purchase'}];
 const g=proposeEvidenceGroups(rs,ms,account);assert.equal(g.length,2);assert.equal(buildEvidencePayload(g,account).length,2);
});

test('real Nubank residual: legacy payments excluded and invoice composition remains exactly 12 debits',()=>{
 const invoice=row('invoice',543.23),values=[.23,1.35,4.03,6.76,29.56,33.09,39.90,42.85,43.89,55,69,217.57];
 const oldValues=[10,10,10,10,30.12,30.98,38,905];
 const oldRows=oldValues.map((v,i)=>({...row('old'+i,v),status:'ja_importada'}));
 const oldMoves=oldValues.map((v,i)=>({...mov('old'+i,v),legacyHash:oldRows[i].hash,legacyDate:oldRows[i].date,legacyValue:v.toFixed(2),legacySource:'extrato_arquivo'}));
 const movements=[...oldMoves,...values.map((v,i)=>mov('invoice'+i,v))];
 assert.equal(proposeEvidenceGroups([invoice,...oldRows],movements,account).length,0);
 const legacy=legacyEvidenceState([invoice,...oldRows],movements,account);
 assert.equal(legacy.reserved.size,8);
 const proposed=proposeEvidenceGroups([invoice,...oldRows],movements.map(m=>({...m,eligible:m.eligible&&!legacy.reserved.has(m.id)})),account);
 assert.equal(proposed.length,1);assert.equal(proposed[0].kind,'composite');assert.equal(proposed[0].movements.length,12);
 assert.equal(buildEvidencePayload(proposed,account)[0].bank_rows[0].value,'543.23');
});
test('documented realallocation is visible for review, never proposed as a new association',()=>{
 const r=row('pix-100',100,'saida','2026-12-02');
 const note='FITID '+r.externalId+'; SHA256 '+'a'.repeat(64)+'. Realocação autorizada do Pix de R$100,00.';
 const m={...mov('original',100,'saida','2026-12-02'),notes:note};
 const s=legacyEvidenceState([r],[m],account);
 assert.deepEqual([...s.reviewRows],[r.id]);assert.deepEqual([...s.reserved],[m.id]);
 assert.equal(proposeEvidenceGroups([{...r,status:'legado'}],[m],account).length,0);
 assert.equal(legacyEvidenceState([r],[{...m,notes:'FITID '+r.externalId}],account).reserved.size,0);
 assert.equal(legacyEvidenceState([r],[{...m,accountId:'different'}],account).reserved.size,0);
 assert.equal(legacyEvidenceState([r],[{...m,value:'101.00'}],account).reviewRows.size,0);
});
test('do not exclude a different instalment merely because its parent has legacy metadata',()=>{
 const r=row('legacy',100,'saida','2026-12-02');
 const metadata={legacyHash:r.hash,legacyDate:r.date,legacyValue:'100.00',legacySource:'extrato_arquivo'};
 const m={...mov('first',100,'saida','2026-12-02'),...metadata};
 const second={...mov('second',100,'saida','2026-12-03'),...metadata,entryId:m.entryId};
 assert.deepEqual([...legacyEvidenceState([r],[m,second],account).reserved],['first']);
});
