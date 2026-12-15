import test from 'node:test';import assert from 'node:assert/strict';import {economicCoverage,economicDecisionCoverage} from './economicCoverage.ts';
test('only latest review per order and missing is not zero',()=>{const r={id:'a',order_id:'o',prediction_snapshot_id:'p',status:'partial',created_at:'2026-11-01',comparison_snapshot:{economic:{blocks:{B4:{observedAmount:10}}}},observed_snapshot:{}};const result=economicCoverage([r,{...r,id:'b',created_at:'2026-11-02',comparison_snapshot:{}}]);assert.equal(result.length,1);assert.equal(result[0].versions,2);assert.equal(result[0].observedSubtotal,null);assert.equal(result[0].pending.length,7);});
test('all eligible sales remain visible even when no economic snapshots exist',()=>{
 const a={id:'a',order_number:'A',channel:'direto',status:'pendente',deleted_at:null,total_value:'100.10'};
 const r=economicDecisionCoverage([a,{...a,id:'b',total_value:null},{...a,id:'c',status:'cancelado'}],[],[]);
 assert.equal(r.total.orders,2);assert.equal(r.total.withGross,1);assert.equal(r.total.recordedGross,100.1);
 assert.equal(r.total.reviewed,0);assert.equal(r.rows[0].margin,null);assert.equal(r.rows[1].gross,null);
 assert.throws(()=>economicDecisionCoverage([a,a],[],[]));
});
test('saved comparison remains partial unless validated and linked prediction exists',()=>{
 const order={id:'o',order_number:'O',channel:'shopee',status:'enviado',deleted_at:null,total_value:100};
 const prediction={id:'p',product_id:'product',variant_id:null,marketplace:'shopee',channel_account_id:'shop',effective_at:'2026-11-01',result_snapshot:{}};
 const review={id:'r',order_id:'o',prediction_snapshot_id:'p',status:'partial',created_at:'2026-11-02',observed_snapshot:{},comparison_snapshot:{economic:{blocks:{B4:{predictedAmount:10,observedAmount:12,status:'validated',delta:2},B5:{predictedAmount:20,observedAmount:15,status:'partial',delta:-5},B6:{predictedAmount:1,observedAmount:2,status:'validated',delta:100}}}}};
 const r=economicDecisionCoverage([order],[review],[prediction]);
 assert.equal(r.rows[0].validatedCount,1);assert.equal(r.rows[0].observedCount,3);
 assert.equal(r.rows[0].comparison[3].delta,2);assert.equal(r.rows[0].comparison[4].delta,null);assert.equal(r.rows[0].comparison[5].delta,null);
 assert.equal(r.rows[0].margin,null);assert.equal(r.rows[0].profit,null);
 assert.equal(economicDecisionCoverage([order],[review],[]).rows[0].validatedCount,0);
});

test('block coverage preserves missing observations and does not promote partial comparison',()=>{
 const order={id:'o',order_number:'O',channel:'direto',status:'concluido',deleted_at:null,total_value:100};
 const review={id:'r',order_id:'o',prediction_snapshot_id:'p',status:'partial',created_at:'2026-11-02',observed_snapshot:{},comparison_snapshot:{economic:{blocks:{B4:{observedAmount:0},B5:{observedAmount:10,predictedAmount:9,delta:1,status:'validated'}}}}};
 const p={id:'p',product_id:null,variant_id:null,marketplace:'direto',channel_account_id:null,effective_at:'2026-11-01',result_snapshot:{}};
 const r=economicDecisionCoverage([order,{...order,id:'o2'}],[review],[p]);
 assert.deepEqual(r.blockCoverage.find(x=>x.block==='B4'),{block:'B4',missing:1,partial:1,validated:0});
 assert.deepEqual(r.blockCoverage.find(x=>x.block==='B5'),{block:'B5',missing:1,partial:0,validated:1});
 assert.deepEqual(r.blockCoverage.find(x=>x.block==='B1'),{block:'B1',missing:2,partial:0,validated:0});
});
