import assert from 'node:assert/strict';
import {emptyAdditional,expandMarginPriority,exactDispatchReference} from './shopeeExtendedMargin.ts';
import {groupMarginPriority,summarizeMarginPriority} from './shopeeMarginPriority.ts';
const row=(id,x={})=>({id,orderId:id,orderSn:id,shopId:'shop',shopName:'Loja',registered:10000,open:10000,paid:0,dueDate:'2027-01-09',bankState:'not_linked',action:'monitor',payoutState:'not_linked',bankAmount:null,payoutAmount:null,...x});
const read=(id,net)=>({status:'observed',observation:{status:'escrow_observed_not_settled',orderId:id,platformEscrowCents:net,commercialGrossCents:10000,observedAt:'2026-12-29T12:00:00Z'}});
const ref={b1Known:50.01,b1Complete:true,b5Base:25,b2b3:{b2:{known:5.004,complete:true},b3:{known:4.004,complete:false},singlePresentation:{productId:'p',id:'kit',name:'Kit'}},presentationProductName:'Produto'};
const extra={...emptyAdditional(),B4:{cents:500,nature:'reference',label:'rateio 30/70'},B6:{cents:150,nature:'registered',label:'despesa externa'},B8:{cents:300,nature:'reference',label:'estrutura'},B9:{cents:200,nature:'reference',label:'capital separado'}};
const data=[row('a'),row('b',{open:5000,paid:5000}),row('c',{open:0,paid:7500,registered:7500,action:'closed',bankState:'documented',bankAmount:7500,payoutAmount:7500,payoutState:'linked',originalForecastCents:10000}),row('d',{open:0,paid:7500,registered:7500,action:'review',bankState:'review',bankAmount:7500,payoutAmount:7500,payoutState:'linked'}),row('e')];
const refs={a:ref,b:ref,c:ref,d:ref,e:ref};
const forecast=expandMarginPriority(data,{a:read('a',9000),b:read('b',9000),e:read('wrong',9000)},refs,{a:extra},'forecast');
assert.equal(forecast.length,3);
const a=forecast[0];
assert.equal(a.costCents,6852);assert.equal(a.netCents,9000);assert.equal(a.balanceCents,2148);
assert.equal(a.gapCents,552);assert.equal(a.capitalCents,200);
assert.equal(a.lines.find(l=>l.block==='B5').nature,'embedded');
assert.equal(a.additionalCount,3);assert.equal(a.complete,false);assert.equal(a.baseComplete,false);assert.equal(a.productName,'Produto');
assert.equal(forecast[1].netCents,null);assert.equal(forecast[2].netCents,null);
const received=expandMarginPriority(data,{},refs,{c:extra},'received');assert.equal(received.length,1);assert.equal(received[0].row.id,'c');assert.equal(received[0].netCents,7500);assert.equal(received[0].balanceCents,648);
assert.equal(summarizeMarginPriority(forecast).comparable,1);
assert.equal(groupMarginPriority(received).presentations.length,1);
const p=expandMarginPriority([row('a')],{a:read('a',9000)},{a:{...ref,b1Known:null}},{a:extra},'forecast')[0];
assert.equal(p.costCents,null);assert.equal(p.state,'unavailable');
assert.throws(()=>expandMarginPriority([row('a'),row('a')],{},refs,{},'forecast'),/Pedido duplicado/);
const report={month:{rows:[{id:'a',amountCents:101},{id:'b',amountCents:500}]},routeGroups:[{routeId:'r',pool:{rows:[{id:'a',amountCents:199}]}}]};
assert.deepEqual(exactDispatchReference([{month:'2026-12',report}],'a'),{cents:300,periods:['2026-12']});
assert.equal(exactDispatchReference([{month:'2026-12',report}],'c').cents,null);
assert.throws(()=>exactDispatchReference([{month:'2026-12',report},{month:'2026-12',report}],'a'),/Competência/);
console.log('PASS E1: B4 identity and disjoint pools, independent cost references, escrow versus actual credit, missing inputs, no repeated B5/B9, no false realised profit.');

const {moneyCents,storedMoneyCents}=await import('./manualMoney.ts');
assert.equal(moneyCents('15.6100000000000000'),null);
assert.equal(storedMoneyCents('15.6100000000000000'),1561);
assert.equal(storedMoneyCents('15.6100000000000001'),null);

// Real PED-00682 structure: received 15.61, B2 absent, known costs 16.83.
// Preserve the confirmed revenue and warning, without fabricating full margin.
const {incompleteCostAlert,incompleteTargetAlert,summarizeKnownEvidence}=await import('./shopeeExtendedMargin.ts');
const pilot=row('pilot',{open:0,paid:1561,registered:1561,action:'closed',bankState:'documented',bankAmount:1561,payoutAmount:1561,payoutState:'linked'});
const partial={...ref,b1Known:15.72,b2b3:{b2:{known:null,complete:false},b3:{known:.30,complete:false},singlePresentation:{id:'p',productId:'prod',name:'Oferta'}}};
const pilotExtra={...emptyAdditional(),B4:{cents:81,nature:'reference',label:'rateio B4'}};
const [alert]=expandMarginPriority([pilot],{}, {pilot:partial},{pilot:pilotExtra},'received');
assert.equal(alert.netCents,1561);assert.equal(alert.costCents,null);assert.equal(alert.marginPct,null);assert.equal(alert.balanceCents,null);
assert.equal(alert.knownSubtotalCents,1683);assert.equal(alert.knownBalanceCents,-122);assert.equal(incompleteCostAlert(alert),true);
assert.deepEqual(summarizeKnownEvidence([alert]),{revenueCents:1561,revenueCount:1,incompleteAlerts:1,knownExcess:122,incompleteTargetAlerts:1,knownTargetGap:591});
assert.equal(summarizeMarginPriority([alert]).comparable,0);
assert.equal(incompleteCostAlert(a),false);assert.equal(incompleteTargetAlert(alert),true);
console.log('PASS: confirmed net does not disappear behind incomplete B2; known-cost excess visible without reporting final margin.');
