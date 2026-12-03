import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestCategory,reviewCategoryOrigin} from './categorySuggestion.ts';
const categories=[{id:'f',name:'Fornecedores',type:'pagar',is_active:true},{id:'t',name:'TRANSPORTE',type:'pagar',is_active:true},{id:'v',name:'Vendas',type:'receber',is_active:true}];
test('purchase, linked logistics and direct sale suggest existing compatible category',()=>{
 assert.equal(suggestCategory({type:'pagar',purchase_order_id:'p'},categories)?.id,'f');
 assert.equal(suggestCategory({type:'pagar',order_id:'o',notes:'FIN-F17:order-logistics'},categories)?.id,'t');
 assert.equal(suggestCategory({type:'receber',order_id:'o'},categories)?.id,'v');
});
test('ambiguous origins, marketplace, free text and missing category do not suggest',()=>{
 for(const entry of [{type:'pagar',purchase_order_id:'p',order_id:'o'},{type:'receber',order_id:'o',sales_channel:'marketplace'},{type:'receber',order_id:'o',marketplace_account:'Adão'},{type:'pagar',notes:'FIN-F17:order-logistics'},{type:'receber',purchase_order_id:'p'}]) assert.equal(suggestCategory(entry,categories),null);
 assert.equal(suggestCategory({type:'pagar',purchase_order_id:'p'},[]),null);
 assert.equal(suggestCategory({type:'pagar',purchase_order_id:'p'},[...categories,{...categories[0],id:'duplicate'}]),null);
 assert.equal(suggestCategory({type:'pagar',purchase_order_id:'p'},[{...categories[0],is_active:false}]),null);
});

test('P06 only received purchases and concluded direct sales qualify for linked batch',()=>{
 const sale={type:'receber',order_id:'o',order:{channel:'direto',channel_account_id:null,status:'concluido',operational_status:'completed',deleted_at:null}};
 assert.equal(reviewCategoryOrigin(sale,categories).state,'linked');
 assert.equal(reviewCategoryOrigin({...sale,order:{...sale.order,channel:'marketplace'}},categories).state,'individual');
 assert.equal(reviewCategoryOrigin({...sale,order:{...sale.order,status:'cancelado'}},categories).state,'review');
 assert.equal(reviewCategoryOrigin({...sale,order:{...sale.order,operational_status:'cancelled'}},categories).state,'review');
 assert.equal(reviewCategoryOrigin({...sale,order:{...sale.order,deleted_at:'2026-08-26'}},categories).state,'review');
 assert.equal(reviewCategoryOrigin({...sale,order:null},categories).state,'review');
 const purchase={type:'pagar',purchase_order_id:'p',purchase:{status:'recebido'}};
 assert.equal(reviewCategoryOrigin(purchase,categories).suggestion?.id,'f');
 assert.equal(reviewCategoryOrigin({...purchase,purchase:{status:'pendente'}},categories).state,'individual');
 assert.equal(reviewCategoryOrigin({...purchase,purchase:{status:'cancelado'}},categories).state,'review');
 assert.equal(reviewCategoryOrigin({type:'pagar'},categories).state,'individual');
});
