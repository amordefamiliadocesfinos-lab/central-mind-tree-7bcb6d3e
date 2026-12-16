import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBankPreview} from './personalBankImport.ts';
import {allocationTotal,compositeEnabled,compositeGroup,compositeReceipt,verifyCardGroup,verifyTransferGroup,type CompositeEvidence} from './personalComposite.ts';
const ctx='context',id='10000000-0000-4000-8000-000000000001',date='2026-12-01';
const status={contract:'fin-mc-composite-v1',context_id:ctx,enabled:true};
const row=(name:string,desc:string,value:string)=>parseBankPreview('id;data;descricao;valor\n'+name+';'+date+';'+desc+';'+value,'csv').rows[0];
test('capability requires contract and exact context',()=>{
 assert.equal(compositeEnabled(status,ctx),true);assert.equal(compositeEnabled(status,'other'),false);
 for(const r of [null,{}, {...status,enabled:'true'},{...status,contract:'other'}])assert.equal(compositeEnabled(r,ctx),false);
});
test('allocation requires distinct positive exact cent amounts',()=>{
 assert.equal(allocationTotal([{entry_id:'a',amount:'3.00'},{entry_id:'b',amount:'4.50'}]),750);
 for(const rows of [[{entry_id:'a',amount:'0'}],[{entry_id:'a',amount:'-1'}],[{entry_id:'a',amount:'0.001'}],[{entry_id:'a',amount:'1'},{entry_id:'a',amount:'1'}]])assert.throws(()=>allocationTotal(rows));
});
test('card receipt and evidence must correspond to all selected allocations',()=>{
 const a=[{entry_id:'a',amount:'3.00'},{entry_id:'b',amount:'4.00'}],r=row('pay','Pagamento fatura','-7.00');
 const e:CompositeEvidence={kind:'card',group_id:id,amount:'7',date,reversed:false,bank_id:'bank',card_id:'card',external_id:'pay',allocation:[...a].reverse()};
 assert.equal(compositeReceipt({group_id:id,replayed:false}).group_id,id);
 assert.throws(()=>compositeReceipt({group_id:'bad',replayed:false}));
 assert.equal(compositeGroup({...status,evidence:e},ctx,id).group_id,id);
 assert.throws(()=>compositeGroup({...status,evidence:e},'other',id));
 assert.doesNotThrow(()=>verifyCardGroup(e,'bank','card',r,a));
 for(const change of [{reversed:true},{card_id:'other'},{amount:'8'},{external_id:'different'},{allocation:[{entry_id:'a',amount:'7'}]}])assert.throws(()=>verifyCardGroup({...e,...change},'bank','card',r,a));
});
test('transfer evidence must match both accounts, directions and source facts',()=>{
 const out=row('out','PIX enviado','-2.50'),incoming=row('in','PIX recebido','2.50');
 const e:CompositeEvidence={kind:'transfer',group_id:id,amount:'2.50',date,reversed:false,from_id:'bank1',to_id:'bank2',debit_external:'out',credit_external:'in'};
 assert.doesNotThrow(()=>verifyTransferGroup(e,'bank1','bank2',out,incoming));
 for(const change of [{reversed:true},{to_id:'other'},{amount:'2.51'},{credit_external:'other'},{date:'2026-12-02'}])assert.throws(()=>verifyTransferGroup({...e,...change},'bank1','bank2',out,incoming));
 assert.throws(()=>verifyTransferGroup(e,'bank1','bank2',incoming,out));
});
