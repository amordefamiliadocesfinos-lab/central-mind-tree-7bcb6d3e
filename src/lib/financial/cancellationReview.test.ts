import test from 'node:test';import assert from 'node:assert/strict';
import {canRegularizeOrder,reviewCancelledOrders} from './cancellationReview.ts';
const active={id:'o',status:'pendente',operational_status:'todo',deleted_at:null};
test('blocks cancelled, soft deleted and unknown status',()=>{
 assert.equal(canRegularizeOrder(active),true);
 for(const delta of [{status:'cancelado'},{operational_status:'cancelled'},{deleted_at:'2026-11-30'},{status:null}])assert.equal(canRegularizeOrder({...active,...delta}),false);
});
test('classifies only visible evidence without treating paid as refund',()=>{
 const orders=[{...active,status:'cancelado'}, {...active,id:'b',deleted_at:'2026-11-30'}, {...active,id:'c',operational_status:'cancelled'}, {...active,id:'d',status:'cancelado'},active];
 const rows=[{id:'e',order_id:'o',type:'receber',value:100,value_paid:30,is_conciliated:false},{id:'f',order_id:'b',type:'pagar',value:20,value_paid:0,is_conciliated:false}];
 const review=reviewCancelledOrders(orders,rows,[{order_id:'c',financial_entry_id:'shared',allocated_value:15}]);
 assert.deepEqual(review.map(r=>r.classification),['pagamento_ou_conciliacao_registrado','obrigacao_ativa','vinculo_compartilhado','sem_vinculo_visivel']);
 assert.equal(review[0].direct[0].value_paid,30);
});
test('inconsistent amounts do not become a refund or deletion instruction',()=>{
 const [r]=reviewCancelledOrders([{...active,status:'cancelado'}],[{id:'e',order_id:'o',type:'receber',value:10,value_paid:11,is_conciliated:false}],[]);
 assert.equal(r.classification,'inconsistente');
});
