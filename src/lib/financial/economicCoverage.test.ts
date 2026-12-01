import test from 'node:test';import assert from 'node:assert/strict';import {economicCoverage,economicResultReview,reviewBlockDetails} from './economicCoverage.ts';
test('only latest review per order and missing is not zero',()=>{const r={id:'a',order_id:'o',prediction_snapshot_id:'p',status:'partial',created_at:'2026-11-01',comparison_snapshot:{economic:{blocks:{B4:{observedAmount:10}}}},observed_snapshot:{}};const result=economicCoverage([r,{...r,id:'b',created_at:'2026-11-02',comparison_snapshot:{}}]);assert.equal(result.length,1);assert.equal(result[0].versions,2);assert.equal(result[0].observedSubtotal,null);assert.equal(result[0].pending.length,7);});
test('current channel coverage counts unique reviewed orders and preserves missing prediction and gross',()=>{
 const orders=[{id:'a',channel:'direto',status:'enviado',deleted_at:null,total_value:100},{id:'b',channel:'direto',status:'pendente',deleted_at:null,total_value:null},{id:'c',channel:'shopee',status:'cancelado',deleted_at:null,total_value:50}];
 const r={id:'r1',order_id:'a',prediction_snapshot_id:'p',status:'partial',created_at:'2026-11-01',comparison_snapshot:{economic:{blocks:{B4:{observedAmount:10}}}},observed_snapshot:{}};
 const p={id:'p',marketplace:'shopee',channel_account_id:'shop',product_id:'product',variant_id:null,commercial_presentation_id:'kit',created_at:'2026-11-01',effective_at:'2026-11-01',result_snapshot:{economic:{contribution:{amount:40,knownContribution:40,completeness:'PARTIAL'},structural:{amount:30,completeness:'COMPLETE'}}}};
 const result=economicResultReview(orders,[p],[r,{...r,id:'r2',created_at:'2026-11-02',prediction_snapshot_id:'missing'},{...r,id:'r3',order_id:'c'}]);
 assert.equal(result.orderCount,2);assert.equal(result.reviewCount,1);assert.equal(result.orphanReviews,1);
 assert.deepEqual(result.channels,[{channel:'direto',orders:2,withoutGross:1,withReview:1,withVisiblePrediction:0,withObservedBlocks:1}]);
 assert.equal(result.snapshots[0].contribution,null);assert.equal(result.snapshots[0].structural,30);
 assert.throws(()=>economicResultReview([orders[0],orders[0]],[],[]));
});
test('comparison exposes historical values without delta for partial evidence or fabricated zero',()=>{
 const row={id:'r',order_id:'o',prediction_snapshot_id:'p',status:'partial',created_at:'2026-11-01',observed_snapshot:{},comparison_snapshot:{economic:{blocks:{B1:{predictedAmount:50,observedAmount:40,delta:-10,status:'partial'},B4:{predictedAmount:20,observedAmount:30,delta:10,status:'validated'},B5:{predictedAmount:0,observedAmount:null,status:'inconclusive'}}}}};
 const r=reviewBlockDetails(row);assert.equal(r.length,9);assert.equal(r[0].delta,null);assert.equal(r[3].delta,10);assert.equal(r[4].observed,null);assert.equal(r[4].predicted,0);assert.equal(r[8].predicted,null);
});
