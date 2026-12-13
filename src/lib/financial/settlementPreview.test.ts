import test from 'node:test';
import assert from 'node:assert/strict';
import {settlementPreview,matchesSettlementAccount,selectedLegacyBalance,receiptMovementMatches,compareReceiptGroup,shopeeAccountCoverage} from './settlementPreview.ts';
test('gross minus observed fees compared to bank credit without rounding invalid input',()=>{assert.equal(settlementPreview(100,20,80)?.matches,true);assert.equal(settlementPreview(100,20,79)?.difference,-1);assert.equal(settlementPreview(100,101,0),null);assert.equal(settlementPreview(100,0.001,100),null);});
test('only same canonical Shopee account; no text inference',()=>{const order={channel:'shopee',channel_account_id:'a'};assert.equal(matchesSettlementAccount({order},'a'),true);assert.equal(matchesSettlementAccount({order,channel_account_id:'b'},'a'),false);assert.equal(matchesSettlementAccount({order},'b'),false);assert.equal(matchesSettlementAccount({order:{channel:'marketplace',channel_account_id:'a'}},'a'),false);});
test('exact input and selected legacy balance reject fractional or duplicate obligations',()=>{
 assert.equal(settlementPreview('100.00','2.00','98.00')?.matches,true);
 assert.equal(settlementPreview('100.000000001','2','98'),null);
 const e={id:'a',value:'100.00',value_paid:'33.33'};
 assert.equal(selectedLegacyBalance([e,{id:'b',value:'1.00',value_paid:'0'}]),6767);
 assert.equal(selectedLegacyBalance([e,e]),null);
 assert.equal(selectedLegacyBalance([{...e,value_paid:'33.333'}]),null);
});
test('receipt matching uses effective movement date and actual movement amount, not principal',()=>{
 const m={id:'m',movement_date:'2026-11-30',value:'95.00',value_paid:'100.00'};
 assert.deepEqual(receiptMovementMatches([m],'2026-11-30','95.00'),[m]);
 assert.deepEqual(receiptMovementMatches([m],'2026-11-30','100'),[]);
 assert.deepEqual(receiptMovementMatches([m],'2026-11-29','95'),[]);
});

test('grouped receipt comparison uses exact selected amounts, same account and effective date',()=>{
 const a={id:'a',value:'45.05',movement_date:'2026-11-30',account_id:'bank',entry:{channel_account_id:'shop'}};
 const b={...a,id:'b',value:'34.95',entry:{channel_account_id:null}};
 assert.deepEqual(compareReceiptGroup([a,b],a.movement_date,'bank','shop','80.00'),{total:80,credit:80,difference:0,matches:true,unknown:1,other:0,allKnownSameShop:false});
 assert.equal(compareReceiptGroup([a,{...b,entry:{channel_account_id:'other'}}],a.movement_date,'bank','shop','80')?.other,1);
 assert.equal(compareReceiptGroup([a],a.movement_date,'bank','shop','80')?.difference,-34.95);
 for(const rows of [[a,a],[a,{...b,account_id:'other'}],[a,{...b,movement_date:'2026-11-29'}],[a,{...b,value:'34.951'}],[]])assert.equal(compareReceiptGroup(rows,a.movement_date,'bank','shop','80'),null);
});

test('coverage counts distinct orders by shop without inferring a receivable or duplicating shared links',()=>{
 const shops=[{id:'a',name:'A'},{id:'b',name:'B'}];
 const orders=[
  {id:'1',channel_account_id:'a',status:'enviado'},{id:'2',channel_account_id:'a',status:'pendente'},
  {id:'3',channel_account_id:'a',status:'cancelado'},{id:'4',channel_account_id:'b',status:'enviado'},
  {id:'5',channel_account_id:'b',status:'pendente'},{id:'6',channel_account_id:null,status:'enviado'},
  {id:'7',channel_account_id:'b',status:'enviado'}
 ];
 const links=[
  {orderId:'1',entryId:'e1',accountId:'a',kind:'direct' as const},
  {orderId:'1',entryId:'e1',accountId:'a',kind:'shared' as const},
  {orderId:'3',entryId:'e3',accountId:'a',kind:'direct' as const},
  {orderId:'4',entryId:'e4',accountId:null,kind:'shared' as const},
  {orderId:'5',entryId:'e5',accountId:'a',kind:'direct' as const}
 ];
 const r=shopeeAccountCoverage(shops,orders,links);
 assert.deepEqual(r.shops,[
  {...shops[0],total:3,cancelled:1,direct:1,sharedOnly:0,missing:1,conflict:0},
  {...shops[1],total:3,cancelled:0,direct:0,sharedOnly:1,missing:1,conflict:1}
 ]);
 assert.equal(r.unmapped,1);
 assert.throws(()=>shopeeAccountCoverage(shops,[orders[0],orders[0]],links));
 assert.equal(matchesSettlementAccount({order:{channel:'shopee',channel_account_id:'a',status:'cancelado'}},'a'),false);
});
