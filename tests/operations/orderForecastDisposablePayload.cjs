// Deterministic test input built by the same pure E06.7 preview used in #1861.
const assert = require('node:assert/strict');
const path = require('node:path');
const compiled = process.argv[2];
const { buildB1Components } = require(path.join(compiled, 'economic-engine/b1.js'));
const { buildOrderForecastPreview } = require(path.join(compiled, 'economic-engine/orderForecastPreview.js'));

const lines = [
  {id:'white-line',productId:'alfajor',variantId:'white',physicalQuantity:72,physicalUnit:'un'},
  {id:'dark-line',productId:'alfajor',variantId:'dark',physicalQuantity:72,physicalUnit:'un'},
];
const processes = [0.20,0.01,0.04,0.05].map((costPerUnit,i)=>({
  id:'process-row-'+i,processId:'process-'+i,processName:'Processo '+i,costPerUnit,isActive:true,
}));
const cost = (id,amount,incidence)=>({
  id,economicKey:id,block:'B3',itemName:id,amount,currency:'BRL',unit:'pedido',effect:'COST',
  numericNature:'SIMULATED',costState:'APPLICABLE_WITH_VALUE',knowledgeState:'KNOWN',incidence,sourceDomain:'fixture',
});
const result = buildOrderForecastPreview({
  orderId:'00000000-0000-4000-a000-000000000001',orderRevision:'fixture-motor-isolado',
  lines,b1ByLine:lines.map(l=>({
    lineId:l.id,physicalUnit:l.physicalUnit,
    components:buildB1Components({productId:l.productId,variantId:l.variantId,bomLines:[],processes,lossMode:'unknown'}),
  })),
  orderComponents:[cost('preparo',3.70,'I-P'),cost('dois-volumes',4,'I-V')],
  pendingBlocks:{B2:'Kit sem configuração própria'},
});
assert.equal(result.ready,true);
assert.equal(result.snapshot.components.filter(c=>c.subcategory==='B1.3'&&c.quantity===144).length,4);
assert.equal(result.snapshot.blocks.B2.amount,null);
assert.equal(result.snapshot.blocks.B3.amount,7.7);
process.stdout.write(JSON.stringify(result.snapshot));
