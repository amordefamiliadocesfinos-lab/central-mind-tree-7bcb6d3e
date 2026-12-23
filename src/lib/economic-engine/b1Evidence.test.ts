import { resolveB1Evidence, type B1EvidenceBom } from './b1Evidence';
import { buildB1Components } from './b1';
import { composeEconomicResult } from './composer';

function equal(actual: unknown, expected: unknown, label: string) {
  if (!Object.is(actual, expected)) throw Error(label + ': ' + String(actual) + ' != ' + String(expected));
}
const base: B1EvidenceBom = {
  id: 'choc', component_id: 'chocolate', variant_id: 'white', product_variant_id: 'alfajor-white', qty_per_unit: 20,
  component: { id: 'chocolate', name: 'Chocolate', category: 'MATÉRIA PRIMA', unit: 'g', cost: 0.0165 },
  component_variant: { id: 'white', variant_name: 'Branco', unit: 'g', cost_override: 0.0165 },
};
const args = {
  productId: 'alfajor', variantId: 'alfajor-white',
  bom: [
    base,
    { ...base, id: 'bopp', component_id: 'bopp', variant_id: 'roll', qty_per_unit: 0.69,
      component: { id: 'bopp', name: 'BOPP', category: 'Embalagens', unit: 'g', cost: 0.036 },
      component_variant: { id: 'roll', variant_name: '221mm', unit: 'g', cost_override: 0.043 } },
    { ...base, id: 'other-output', product_variant_id: 'alfajor-dark' },
  ],
  processes: [{ id: 'process-row', process_id: 'process', cost_per_unit: 0.15, is_active: true }],
  purchases: [
    { id: 'pc71', product_id: 'chocolate', variant_id: 'white', unit_price: 181, conversion_factor: 10000, stock_unit_label: 'g',
      order: { status: 'recebido', billing_status: 'invoiced', billed_at: '2026-12-15T15:00:00Z' } },
    { id: 'pc73', product_id: 'chocolate', variant_id: 'white', unit_price: 999, conversion_factor: 10000, stock_unit_label: 'g',
      order: { status: 'confirmado', billing_status: 'pending', billed_at: null } },
  ],
  cutoff: '2026-12-17T23:59:59Z', lossMode: 'provisional-zero-open' as const,
};
const result = resolveB1Evidence(args);
equal(result.operationalCfu, 0.54167, 'B1 known subtotal');
equal(result.materials, 0.39167, 'materials include primary packaging once');
equal(result.processes, 0.15, 'manufacturing process');
equal(result.completeCfu, null, 'loss unknown');
equal(result.lines.length, 2, 'only selected physical variant');
equal(result.lines[0].resolved.sourceId, 'pc71', 'actual acquisition not replenishment');
equal(result.lines[1].component?.subcategory, 'B1.2', 'primary wrapping B1.2');
const original = composeEconomicResult({ components: buildB1Components({
  productId: args.productId, variantId: args.variantId,
  bomLines: result.lines.map(l => l.line),
  processes: [{ id: 'process-row', processId: 'process', processName: 'Processo', costPerUnit: 0.15, isActive: true }],
  lossMode: args.lossMode,
}) });
equal(result.operationalCfu, original.blocks.B1.knownNetAmount, 'same established B1 composer');
const historical = resolveB1Evidence({ ...args, bom: [{ ...base, component_variant: { ...base.component_variant!, cost_override: null } }], purchases: [] });
equal(historical.lines[0].resolved.source, 'product_cost', 'historical reference visible');
equal(historical.lines[0].counted, false, 'historical not counted');
equal(historical.operationalCfu, 0.15, 'no false historical addition');
const invalid = resolveB1Evidence({ ...args, bom: [{ ...base, component_variant: null }] });
equal(invalid.lines[0].resolved.source, 'missing', 'unresolved variant not substituted');
equal(resolveB1Evidence({ ...args, bom: [], lossMode: 'not-applicable' }).completeCfu, null, 'missing BOM not zero');
console.log('economic-engine/b1Evidence.test: OK');

const massBom={...base,id:'mass',component_id:'pg',variant_id:'bulk',qty_per_unit:1000,component:{id:'pg',name:'Porto',category:'MATÉRIA PRIMA',unit:'g',cost:null},component_variant:{id:'bulk',variant_name:'Produção',unit:'g',cost_override:null}};
const massArgs={...args,bom:[massBom],processes:[],cutoff:'2026-12-23',packCatalog:{variants:[
  {id:'bulk',product_id:'pg',unit:'g',is_active:true,attributes:{controle:'gramas',uso:'producao'}},
  {id:'pack',product_id:'pg',unit:'un',is_active:true,attributes:{uso:'venda_producao',conteudo_g:10000}},
],presentations:[]},purchases:[{id:'mass-purchase',product_id:'pg',variant_id:'pack',unit_price:138.96,ordered_purchase_qty:10,conversion_factor:1,stock_unit_label:'un',presentation_snapshot:{is_approximate:false},order:{id:'purchase',status:'recebido',billing_status:'invoiced',billed_at:'2026-11-26',conversion_receipts:[{id:'r',status:'confirmed',confirmed_at:'2026-11-26',items:[{id:'ri',purchase_order_item_id:'mass-purchase',received_purchase_qty:10}]}]}}]};
const massResult=resolveB1Evidence(massArgs);
if(Math.abs(massResult.materials!-13.896)>1e-9)throw Error('reference per gram of purchased packs');
equal(massResult.lines[0].resolved.sourceId,'mass-purchase','source identity');
equal(massResult.lines[0].line.purchaseNote?.includes('100000 g'),true,'nominal mass provenance exposed');
equal(resolveB1Evidence({...massArgs,packCatalog:null}).lines[0].resolved.source,'missing','no inference without catalog');
const newer={id:'direct',product_id:'pg',variant_id:'bulk',unit_price:20,conversion_factor:1000,stock_unit_label:'g',order:{status:'recebido',billing_status:'invoiced',billed_at:'2026-12-21'}};
equal(resolveB1Evidence({...massArgs,purchases:[...massArgs.purchases,newer]}).lines[0].resolved.sourceId,'direct','newer direct reference prevails');
