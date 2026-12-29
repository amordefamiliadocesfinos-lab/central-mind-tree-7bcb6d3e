import assert from 'node:assert/strict';
import {buildChannelReceivables,summarizeChannelRows} from './multichannelReceivables.ts';
const today='2026-12-29',from='2026-12-15',until='2027-01-28';
const shop={id:'ml',name:'ML Adão',platform_id:'ml-platform',platform:{id:'ml-platform',name:'Mercado Livre',group_type:'marketplace'}};
const metadata={schema:'fin_op_marketplace_pilot_v1',mp_report_order_id:'123',mp_operation_id:'456',financial:{release_state:'forecast_not_bank_confirmed',reported_release_date:'2027-01-07',mp_report_net:8.86,product_gross:23.9}};
const e={id:'r',order_id:'o',parent_entry_id:null,channel_account_id:'ml',platform_id:'ml-platform',sales_channel:'mercado_livre',value:'8.86',value_paid:'0',value_supplier_credit:'0',value_historical_settlement:'0',due_date:'2027-01-07',payment_date:null,is_conciliated:false,import_source:null,import_external_id:null,order:{id:'o',channel:'mercado_livre',channel_account_id:'ml',internal_order_number:'PED-00537',order_number:'123',status:'pendente',operational_status:'finalized',deleted_at:null,total_value:'19.99',ml:metadata}};
const bank={id:'m',entry_id:'r',account_id:'b',movement_date:'2026-12-26',value:'8.86',import_source:'extrato_arquivo',import_hash:'hash',import_external_id:'456',account:{name:'Mercado Pago',type:'banco'}};
const paid={...e,value_paid:'8.86',due_date:'2026-12-26',payment_date:'2026-12-26',is_conciliated:true,order:{...e.order,ml:{...metadata,financial:{...metadata.financial,release_state:'bank_confirmed',actual_credit_amount:8.86,actual_release_date:'2026-12-26',actual_reference_id:'456',actual_bank_account:'Mercado Pago'}}}};
const build=(rows,moves=[],identities=moves,links=new Set(),groups=new Map())=>buildChannelReceivables(rows,[shop],moves,identities,links,groups,today);
let r=build([e]); assert.equal(r.rows[0].netForecast,886);assert.equal(r.rows[0].received,null);assert.equal(summarizeChannelRows(r.rows,today,until,from,'').open,886);
r=build([paid],[bank]);assert.equal(r.rows[0].state,'conciliated');assert.equal(r.rows[0].timingDays,-12);assert.equal(r.rows[0].forecastDate,'2027-01-07');assert.equal(summarizeChannelRows(r.rows,today,until,from,'').statement,886);
r=build([paid],[bank],[bank,{...bank,id:'duplicate',entry_id:'elsewhere'}]);assert.equal(r.rows[0].state,'review');assert.equal(summarizeChannelRows(r.rows,today,until,from,'').received,0);
r=build([paid,{...e,id:'r2',order_id:'o2',order:{...e.order,id:'o2'}}],[bank]);assert.equal(r.rows[0].state,'review');assert.equal(r.rows[0].operation,null);assert.equal(summarizeChannelRows(r.rows,today,until,from,'').received,0);
r=build([{...e,value_historical_settlement:'8.86'}]);assert.equal(r.rows[0].state,'historic');assert.equal(summarizeChannelRows(r.rows,today,until,from,'').open,0);
r=build([paid],[bank],[bank],new Set(['r']));assert.equal(r.rows.length,0);assert.equal(r.exceptions.length,1);
const direct={...e,channel_account_id:null,platform_id:null,sales_channel:'whatsapp',order:{...e.order,channel:'whatsapp',channel_account_id:null,ml:null},due_date:'2026-12-26',value:'20',value_paid:'20',payment_date:'2026-12-26',is_conciliated:true};
const payment={...bank,value:'10',import_external_id:null,import_hash:null,import_source:null,account:{name:'Caixa',type:'caixa'}};
r=build([direct],[payment,{...payment,id:'m2',movement_date:'2026-12-25'}]);assert.equal(r.rows[0].received,2000);assert.equal(r.rows[0].reconciled,2000);assert.equal(summarizeChannelRows(r.rows,today,until,'2026-12-26','').received,1000);
r=build([{...direct,sales_channel:'direto'}]);assert.equal(r.rows.length,0);assert.equal(r.exceptions.length,1);
const compensated={...paid,order:{...paid.order,ml:{...paid.order.ml,financial:{...paid.order.ml.financial,release_state:'bank_confirmed_after_adjustments'}}}};
r=build([compensated],[{...bank,import_hash:null,import_source:'conciliacao_manual_compensada_mp'}]);assert.equal(r.rows[0].creditKind,'compensated');assert.equal(summarizeChannelRows(r.rows,today,until,from,'').compensated,886);assert.equal(summarizeChannelRows(r.rows,today,until,from,'').statement,0);
r=build([{...e,channel_account_id:null,platform_id:null,order:{...e.order,channel:'ecommerce',channel_account_id:null},sales_channel:'ecommerce'}]);assert.equal(r.rows[0].netForecast,null);
console.log('PASS: forecast and realized MP, exact operation uniqueness, historical exclusion, grouped/direct payments, compensation and channel isolation.');

// Names are display-only. Exact persisted platform/account FK identifies the family.
const renamed={...shop,name:'Renamed store',platform:{...shop.platform,name:'New title'}};
assert.equal(buildChannelReceivables([e],[renamed],[],[],new Set(),new Map(),today).rows.length,1);
assert.equal(build([{...e,platform_id:'another'}]).rows.length,0);
const sho={...e,id:'s',order_id:'other',sales_channel:'shopee',import_source:'fin_rc01_c_shopee_new_order',order:{...e.order,id:'other',channel:'shopee'}};
assert.equal(build([e,sho]).rows.length,0); // one platform cannot establish two canonical families.


// FIN-RC01 canonical review: an old registered baixa without linked cash
// stays visible, but is not a current-period exception or verified receipt.
const old={...direct,due_date:'2026-03-01',payment_date:'2026-03-02',is_conciliated:false};
r=build([old]);assert.equal(r.rows[0].state,'review');assert.equal(r.rows[0].reviewDate,'2026-03-02');assert.equal(r.rows[0].creditDate,null);assert.equal(r.rows[0].received,null);
assert.equal(summarizeChannelRows(r.rows,today,until,from,'').review,0);
assert.equal(summarizeChannelRows(r.rows,today,until,from,'').reviewOutside,1);
assert.equal(summarizeChannelRows(r.rows,today,until,'2026-03-01','').review,1);
r=build([{...old,payment_date:null}]);assert.equal(summarizeChannelRows(r.rows,today,until,from,'').review,1);
r=build([{...old,value_paid:'10'}]);assert.equal(summarizeChannelRows(r.rows,today,until,from,'').review,1);
r=build([old],[payment]);assert.equal(summarizeChannelRows(r.rows,today,until,from,'').review,1);
r=build([old],[{...payment,movement_date:'invalid'}]);assert.equal(summarizeChannelRows(r.rows,today,until,from,'').review,1);
r=build([{...direct,sales_channel:'direto'}]);assert.equal(r.exceptions[0].kind,'identity');assert.equal(r.exceptions[0].orderNumber,'PED-00537');
r=build([{...direct,value:'20.000000000001'}]);assert.equal(r.exceptions[0].kind,'precision');assert.equal(r.rows.length,0);


// Coverage is a separate count of new orders, not a monetary projection.
import {buildOrderCoverage,coverageStart,summarizeCoverage} from './orderChannelCoverage.ts';
const coverageOrder={id:'o',channel:'mercado_livre',channel_account_id:'ml',internal_order_number:'PED-00537',order_number:'123',created_at:'2026-12-20T03:00:00Z',status:'pendente',operational_status:'finalized',deleted_at:null};
const extraOrder=(id,patch={})=>({...coverageOrder,id,internal_order_number:id,...patch});
const projected=build([e]).rows;
const coverage=buildOrderCoverage([coverageOrder,extraOrder('missing'),extraOrder('inactive'),extraOrder('alternative'),extraOrder('bad',{channel:'social'}),extraOrder('cancelled',{status:'cancelado'}),extraOrder('transition',{created_at:'2026-12-20T02:59:59Z'}),coverageOrder],[e],projected,[{id:'x',order_id:'inactive',lifecycle_status:'cancelled'}],new Set(['alternative']),[shop],coverageStart(today),today);
assert.deepEqual(summarizeCoverage(coverage),{total:5,covered:1,review:1,preserved:2,missing:1});
assert.equal(coverage.find(r=>r.orderId==='missing').state,'missing');
assert.equal(coverage.find(r=>r.orderId==='bad').state,'review');
assert.equal(coverageStart('2027-02-05'),'2027-01-07');
assert.equal(buildOrderCoverage([coverageOrder],[e],[],[],new Set(),[shop],coverageStart(today),today)[0].state,'review');
