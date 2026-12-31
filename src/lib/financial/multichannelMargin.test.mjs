import assert from 'node:assert/strict';
import {multichannelMargin} from './multichannelMargin.ts';
import {salesChannelFamily} from '../salesChannels.ts';
assert.equal(salesChannelFamily('whatsapp'),'direct');assert.equal(salesChannelFamily('direto'),'direct');assert.equal(salesChannelFamily('marketplace'),'others');
const ref={cents:500,complete:true,lines:1,covered:1,b2b3:{b2:{known:1.25,complete:true,source:'matrix'},b3:{known:.50,complete:false,source:'matrix'}}};
const cost=(cents)=>({cents,nature:cents===null?'pending':'reference',label:'existing source'});
const extra={B4:cost(200),B6:cost(null),B7:cost(0),B8:cost(90),B9:cost(100)};
let m=multichannelMargin({channel:'mercado_livre'},{base:900,label:'Líquido MP'},ref,extra);
assert.equal(m.subtotal,965);assert.equal(m.balance,-65);assert.equal(m.capital,100);assert.equal(m.lines.find(x=>x.block==='B5').nature,'embedded');assert.equal(m.allRequiredComplete,false);
m=multichannelMargin({channel:'whatsapp'},{base:1000,label:'Principal'},ref,extra);
assert.equal(m.lines.find(x=>x.block==='B5').nature,'pending');assert.equal(m.lines.find(x=>x.block==='B7').cents,0);
m=multichannelMargin({channel:'direto'},null,ref,extra);assert.equal(m.balance,null);assert.equal(m.subtotal,965);
m=multichannelMargin({channel:'shopee'},{base:900,label:'Escrow'},undefined,undefined);assert.equal(m.subtotal,null);assert.equal(m.balance,null);assert.equal(m.lines.find(x=>x.block==='B5').nature,'embedded');
console.log('PASS: all nine blocks, explicit known zero, no fee duplication, separate capital and incomparable bases.');

import {commercialMarginDecisions,groupCommercialDecisions} from './multichannelMargin.ts';
const full={...ref,b2b3:{...ref.b2b3,offers:1,matched:1,singlePresentation:{id:'kit18',productId:'alfajor',name:'Kit 18'}},presentationProductName:'Alfajor'};
const input=(id,channel,base,label,reference=full,shop='s')=>{
 const row={id,orderId:id,orderNumber:id,channel,shopId:shop,shopName:shop};
 const basis=base===null?null:{base,label};
 return {row,basis,ref:reference,margin:multichannelMargin(row,basis,reference,extra)};
};
const decisions=commercialMarginDecisions([
 input('ml','mercado_livre',900,'Líquido MP'),
 input('sh','shopee',1300,'Líquido Shopee'),
 input('sh-zero','shopee',0,'Líquido Shopee'),
 input('mp-received','mercado_livre',1300,'Crédito conciliado'),
 input('unknown','mercado_livre',null,''),
 input('direct','whatsapp',1300,'Principal cadastrado'),
 input('other-shop','mercado_livre',900,'Líquido MP',full,'s2'),
 input('multi','mercado_livre',900,'Líquido MP',{...full,b2b3:{...full.b2b3,offers:2,matched:2}}),
 input('dup','mercado_livre',900,'Líquido MP'),input('dup','mercado_livre',900,'Líquido MP'),
]);
const find=id=>decisions.find(x=>x.row.id===id);
assert.equal(decisions.length,8);assert.equal(find('dup'),undefined);
assert.equal(find('ml').state,'negative');assert.equal(find('ml').excess,65);assert.equal(find('ml').minimumTargetNet,null);
assert.equal(find('sh').state,'below_target');assert.equal(find('sh').targetGap,55);assert.equal(find('sh').minimumTargetNet,1379);
assert.equal(find('sh-zero').state,'negative');assert.equal(find('sh-zero').targetGap,null);
assert.equal(find('direct').state,'partial');assert.equal(find('direct').targetGap,null);
assert.equal(find('unknown').state,'pending');assert.equal(find('unknown').balance,null);
assert.equal(find('multi').presentation,null);
const groups=groupCommercialDecisions(decisions,'presentation');
assert.equal(groups.length,6);assert.equal(groups.find(x=>x.channel==='mercado_livre'&&x.shop==='s'&&x.basis==='Líquido MP').orders,1);
assert.equal(groups.find(x=>x.channel==='mercado_livre'&&x.shop==='s'&&x.basis==='Crédito conciliado').balance,335);
assert.equal(groups.find(x=>x.channel==='mercado_livre'&&x.basis==='Base não evidenciada').base,null);
assert.equal(groups.find(x=>x.channel==='shopee').excess,965);
assert.equal(groupCommercialDecisions(decisions,'shop').find(x=>x.channel==='mercado_livre'&&x.shop==='s'&&x.basis==='Líquido MP').orders,2);
console.log('PASS E5: known-cost bounds, Shopee-only target, no duplicate orders, canonical single offers and separate bases/stores.');
