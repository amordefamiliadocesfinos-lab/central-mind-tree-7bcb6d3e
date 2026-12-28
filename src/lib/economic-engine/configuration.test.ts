import { buildConfiguredBlockComponents, configurationOccurrencesForScope, matchesEconomicConfigurationScope } from './configuration';
import { composeEconomicResult } from './composer';
import { acquisitionReference, type Acquisition } from '../financial/industrialEvidence';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error('economic-engine/configuration.test: ' + message);
}

function equal(actual: unknown, expected: unknown, message: string) {
  assert(Object.is(actual, expected), message + ': esperado ' + String(expected) + ', recebido ' + String(actual));
}

// OPE B2/B3: o contrato do banco proíbe B3 com CP FK.
// B2 pertence à apresentação. B3 é perfil de pedido, compartilhado entre
// sabores/variantes, com escolha de família feita por evidência física à parte.
const scope = (variantId:string|null,commercialPresentationId:string|null,isCompositeKit:boolean) =>
  ({variantId,commercialPresentationId,isCompositeKit});
const applicability = (block:'B2'|'B3',variantId:string|null,commercialPresentationId:string|null,code='LEGADO') =>
  ({block,variantId,commercialPresentationId,code});
assert(matchesEconomicConfigurationScope(applicability('B2','branco','ap18'),scope('branco','ap18',false)),'B2 aceita apresentação exata');
assert(!matchesEconomicConfigurationScope(applicability('B2','branco','ap18'),scope('branco','ap36',false)),'B2 não herda outra apresentação');
assert(!matchesEconomicConfigurationScope(applicability('B3','branco','ap18'),scope('branco','ap18',false)),'B3 com FK comercial é sempre inválida');
assert(matchesEconomicConfigurationScope(applicability('B3',null,null,'B3-MATRIZ-V11-A02'),scope('branco','ap18',false)),'B3 V1.1 pertence ao pedido e serve variante simples');
assert(matchesEconomicConfigurationScope(applicability('B3',null,null,'B3-MATRIZ-V11-A02'),scope(null,'kit18',true)),'B3 V1.1 pode servir kit composto após prova do perfil');
assert(!matchesEconomicConfigurationScope(applicability('B3','branco',null),scope('branco','kit18',true)),'B3 genérica legada não herda kit composto');
assert(matchesEconomicConfigurationScope(applicability('B3','branco',null),scope('branco','ap18',false)),'B3 genérica antiga ainda é opção em simples');
assert(!matchesEconomicConfigurationScope(applicability('B3','preto',null),scope('branco','ap18',false)),'B3 genérica não cruza variante');

const b2 = buildConfiguredBlockComponents({
  configuration: {
    id: 'cfg-b2-h18',
    block: 'B2',
    code: 'B2-H18',
    name: 'Bandeja H-18 + rótulo',
    isZeroConfirmed: false,
    productId: 'alfajor',
    variantId: 'branco',
    commercialPresentationId: 'ap18',
  },
  occurrenceMultiplier: 2,
  lines: [
    {
      id: 'line-h18',
      componentProductId: 'h18',
      componentVariantId: null,
      componentName: 'BANDEJA H-18',
      unit: 'un',
      quantity: 1,
      incidence: 'I-A',
      subcategory: 'B2.1',
      productCost: { source: 'product_cost', unitCost: 0.76, sourceId: 'h18' },
    },
    {
      id: 'line-label',
      componentProductId: 'label',
      componentVariantId: null,
      componentName: 'ROTULO ALFAJOR PARA BANDEJA',
      unit: 'un',
      quantity: 1,
      incidence: 'I-A',
      subcategory: 'B2.1',
      productCost: { source: 'product_cost', unitCost: 0.01, sourceId: 'label' },
    },
  ],
});

const b2Result = composeEconomicResult({ components: b2 });
equal(b2Result.blocks.B2.amount, 1.54, 'duas apresentações H18 devem custar 2 × R$0,77');

const b3Zero = buildConfiguredBlockComponents({
  configuration: {
    id: 'cfg-b3-zero',
    block: 'B3',
    code: 'B3-SEM-EXTRA',
    name: 'Sem embalagem extra / retirada',
    isZeroConfirmed: true,
    productId: 'alfajor',
    variantId: 'branco',
    commercialPresentationId: null,
  },
  lines: [],
});

const b3ZeroResult = composeEconomicResult({ components: b3Zero });
equal(b3ZeroResult.blocks.B3.amount, 0, 'configuração B3 zero deve produzir zero comprovado');
equal(b3Zero[0].costState, 'PROVEN_ZERO', 'zero explícito deve permanecer zero comprovado');

const incomplete = buildConfiguredBlockComponents({
  configuration: {
    id: 'cfg-b3-pending',
    block: 'B3',
    code: 'B3-ENVIO',
    name: 'Envio digital',
    isZeroConfirmed: false,
    productId: 'alfajor',
    variantId: 'branco',
    commercialPresentationId: null,
  },
  lines: [],
});

const incompleteResult = composeEconomicResult({ components: incomplete });
equal(incompleteResult.blocks.B3.completeness, 'PARTIAL', 'configuração sem composição deve ficar parcial');
equal(incompleteResult.blocks.B3.amount, null, 'configuração incompleta não pode virar zero');

const missingCost = buildConfiguredBlockComponents({
  configuration: {
    id: 'cfg-b2-missing',
    block: 'B2',
    code: 'B2-CAIXA',
    name: 'Caixa com divisões',
    isZeroConfirmed: false,
    productId: 'alfajor',
    variantId: 'branco',
    commercialPresentationId: 'ap18',
  },
  lines: [{
    id: 'unknown-line',
    componentProductId: 'divider',
    componentVariantId: null,
    componentName: 'Divisória',
    unit: 'un',
    quantity: 1,
    incidence: 'I-A',
  }],
});

const missingResult = composeEconomicResult({ components: missingCost });
equal(missingResult.blocks.B2.completeness, 'PARTIAL', 'componente sem custo deve ficar parcial');
equal(missingResult.blocks.B2.knownNetAmount, 0, 'custo desconhecido não pode ser inventado');


 // OPE-CAN01: same acquisition evidence as B1/Financeiro, not latest order regardless of unit/status.
const boxPurchase: Acquisition = {
  id: 'received-invoiced-box', product_id: 'box', variant_id: '24x16x8',
  unit_price: 89, conversion_factor: 100, stock_unit_label: 'un',
  order: { status: 'recebido', billing_status: 'invoiced', billed_at: '2026-11-06T15:00:00Z' },
};
const purchaseRows: Acquisition[] = [
  boxPurchase,
  { ...boxPurchase, id: 'new-order', unit_price: 100, order: { status: 'confirmado', billing_status: 'pending', billed_at: null } },
  { ...boxPurchase, id: 'wrong-unit', stock_unit_label: 'cx', conversion_factor: 1, order: { status: 'recebido', billing_status: 'invoiced', billed_at: '2026-12-01T15:00:00Z' } },
  { ...boxPurchase, id: 'future', unit_price: 120, order: { status: 'recebido', billing_status: 'invoiced', billed_at: '2026-12-20T15:00:00Z' } },
];
const acquisition = acquisitionReference(purchaseRows, 'box', '24x16x8', 'un', '2026-12-16T23:59:59Z');
equal(acquisition?.sourceId, boxPurchase.id, 'B2/B3 deve compartilhar evidência de aquisição compatível');
equal(acquisition?.cost, 0.89, 'preço deve ser convertido na unidade física');
assert(acquisition, 'aquisição esperada');
const reconciled = buildConfiguredBlockComponents({
  configuration: { id: 'box-cfg', block: 'B3', code: 'BOX', name: 'Caixa', isZeroConfirmed: false, productId: 'alfajor', variantId: 'branco', commercialPresentationId: null },
  lines: [{
    id: 'box-line', componentProductId: 'box', componentVariantId: '24x16x8', componentName: 'Caixa', unit: 'un', quantity: 1, incidence: 'I-P',
    latestPurchase: { source: 'latest_purchase', unitCost: acquisition.cost, sourceId: acquisition.sourceId },
    variantOverride: { source: 'variant_override', unitCost: 1.02 },
  }],
});
equal(composeEconomicResult({ components: reconciled }).blocks.B3.amount, 0.89, 'B3 usa aquisição comprovada em vez de cadastro anterior');
equal(reconciled[0].sourceId, boxPurchase.id, 'preservar rastreabilidade do item de compra');
equal(acquisitionReference([purchaseRows[1], purchaseRows[2]], 'box', '24x16x8', 'un', '2026-12-16T23:59:59Z'), null, 'pedido não recebido e unidade incompatível não são aquisição');

console.log('economic-engine/configuration.test: OK');

const config = { id:'mixed-drivers', block:'B3' as const, code:'BOX', name:'Expedição', isZeroConfirmed:false, productId:'alfajor', variantId:'branco', commercialPresentationId:null };
const line = {id:'box',componentProductId:'box',componentVariantId:null,componentName:'Caixa',unit:'un',quantity:1,incidence:'I-V' as const,productCost:{source:'product_cost' as const,unitCost:2.5}};
const drivers = buildConfiguredBlockComponents({configuration:config,lines:[line,{...line,id:'labor',componentProductId:'labor',incidence:'I-P',productCost:{source:'product_cost',unitCost:1.5}},{...line,id:'tray',componentProductId:'tray',incidence:'I-A',productCost:{source:'product_cost',unitCost:0.6}}],occurrences:{presentations:4,orders:1,volumes:2}});
equal(composeEconomicResult({components:drivers}).blocks.B3.amount,8.9,'two volumes, one order, four presentations independently');
equal(drivers[0].quantity,2,'volume count');
equal(drivers[1].quantity,1,'order count');
equal(drivers[2].quantity,4,'presentation count');
for(const bad of [undefined,0,-1,1.5,NaN]){
 const missing=buildConfiguredBlockComponents({configuration:config,lines:[line],occurrences:{presentations:4,orders:1,volumes:bad}});
 equal(missing[0].amount,null,'unknown volume cannot become one');
 equal(missing[0].costState,'METHODOLOGY_PENDING','missing volume driver');
}
equal(buildConfiguredBlockComponents({configuration:config,lines:[{...line,quantity:0}],occurrences:{volumes:1}})[0].amount,null,'zero quantity not proven zero');
equal(buildConfiguredBlockComponents({configuration:config,lines:[{...line,unit:null}],occurrences:{volumes:1}})[0].amount,null,'unknown identity/unit cannot cost');
equal(buildConfiguredBlockComponents({configuration:config,lines:[{...line,incidence:'I-H'}],occurrences:{orders:1}})[0].amount,null,'hours not inferred');
equal(buildConfiguredBlockComponents({configuration:{...config,isZeroConfirmed:true},lines:[line],occurrences:{orders:1}})[0].amount,null,'zero config cannot conceal positive component');


// Multiple commercial offers reuse the B2 presentation driver, never order
// or volume drivers (which only belong to the one order preparation).
const scopeDrivers=configurationOccurrencesForScope('B2',3,2,true);
const groupedB2=buildConfiguredBlockComponents({configuration:{...config,block:'B2'},lines:[
 {...line,id:'group-label',incidence:'I-A'},
 {...line,id:'order-label',incidence:'I-P'},
 {...line,id:'volume-label',incidence:'I-V'},
],occurrences:scopeDrivers});
equal(groupedB2[0].amount,7.5,'B2 presentation count scales only I-A');
equal(groupedB2[1].amount,null,'B2 offer cannot multiply order incidence');
equal(groupedB2[2].amount,null,'B2 offer cannot reuse whole-order volumes');
equal(configurationOccurrencesForScope('B3',3,2,false).orders,1,'one B3 driver for whole order');
equal(configurationOccurrencesForScope('B2',3,2,false).orders,1,'single order legacy scope unchanged');
