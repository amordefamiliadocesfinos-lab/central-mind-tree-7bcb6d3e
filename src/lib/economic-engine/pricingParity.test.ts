import { calculatePricingV2 } from '../financial/pricingV2Calculation';
import { calculateShopeeAdapterScenario, type ShopeeAdapterInput } from './shopeeAdapter';
import { formatEconomicRatio } from './formatEconomicRatio';
import { buildGeneralEconomicSnapshot } from './snapshot';
import { separationEconomicScope, type EconomicKitPresentation } from './separationScope';

function equal(actual: unknown, expected: unknown, label: string) {
  if (!Object.is(actual, expected)) throw new Error(label + ': ' + String(actual) + ' != ' + String(expected));
}
function close(actual: number | null, expected: number, label: string) {
  if (actual === null || !Number.isFinite(actual) || Math.abs(actual - expected) > 1e-8)
    throw new Error(label + ': ' + String(actual) + ' != ' + String(expected));
}

const input: ShopeeAdapterInput = {
  channelAccountId:'synthetic-account', offerMappingId:'synthetic-offer',
  unitPrice:100, q:1, presentation:1, adsPct:0, affiliatePct:0, retMCharges:0,retMBenefits:0,
  costPerUnit:40,targetMarginPct:20,baselinePrice:90,
  policy:{commissionPct:10,transactionPct:0,servicePct:0,tsiBands:[{minInclusive:0,maxExclusive:null,amount:0,label:'synthetic'}],walls:[]},
  rule:{engineVersion:'test',ruleVersion:'synthetic',effectiveFrom:null,effectiveTo:null,sourceRefs:['isolated-test'],confidence:'high',warnings:[]},
};

// An aligned sales unit has equal monetary contribution, but NOT an equal margin.
const manual = calculatePricingV2({pack_qty:1,pack_cost:40,unit_price:100},0.1,0,0.2);
const shopee = calculateShopeeAdapterScenario(input).scenario;
close(manual.net_received, shopee.result.repasse, 'aligned net proceeds');
close(manual.net_received-manual.unit_cost,50,'manual contribution');
close(shopee.currentContribution,50,'Shopee contribution');
close(manual.margin_pct,0.5,'manual margin over gross');
close(shopee.marginCurrent,50/90,'Shopee margin over repasse');
close(manual.ideal_price,40/0.7,'manual target over gross');
close(shopee.requiredRepasse,50,'Shopee target over repasse');

// Display uses decimal ratios exactly once. A 100x understatement was present in the old UI.
equal(formatEconomicRatio(shopee.absorptionPct),'10%','channel absorption');
equal(formatEconomicRatio(shopee.marginCurrent!),'55,56%','margin over repasse');
equal(formatEconomicRatio(shopee.tceBe!),'18%','TCE-BE');
equal(formatEconomicRatio(manual.margin_pct,2),'50,00%','preserve manual precision');
equal(formatEconomicRatio(-0.18),'-18%','negative TCE-BE');

const direct = calculatePricingV2({pack_qty:10,pack_cost:30,unit_price:10},0,2,0.2);
close(direct.unit_cost,3,'manual pack divided by quantity');
close(direct.net_received,8,'direct sale with only manual fixed costs');
close(direct.margin_pct,0.5,'direct sale without imported Shopee fee');
close(direct.ideal_price,6.25,'direct target');
close(direct.scenarios[0].new_price,11,'existing scenario +10%');
close(direct.scenarios[0].new_margin,6/11,'existing scenario margin');

// Shopee quantity is sales presentations, not the manual pack divisor.
const multi = calculateShopeeAdapterScenario({...input,q:2,presentation:3,unitPrice:100,costPerUnit:10,retMCharges:5,policy:{...input.policy,tsiBands:[{minInclusive:0,maxExclusive:null,amount:4,label:'synthetic'}]}}).scenario;
equal(multi.volumePhysical,6,'physical quantity');
equal(multi.result.ticket,200,'two commercial units');
equal(multi.result.tsiTotal,8,'per commercial unit charge twice');
equal(multi.result.retMChargesTotal,5,'order charge once');
equal(multi.result.repasse,167,'channel proceeds');
equal(multi.costTotal,60,'physical cost');
equal(multi.currentContribution,107,'order contribution');

const tiers = {...input,policy:{...input.policy,tsiBands:[{minInclusive:0,maxExclusive:80,amount:4,label:'low'},{minInclusive:80,maxExclusive:null,amount:16,label:'high'}],walls:[80]}};
const before = calculateShopeeAdapterScenario({...tiers,unitPrice:79.99}).scenario;
const after = calculateShopeeAdapterScenario({...tiers,unitPrice:80}).scenario;
equal(before.result.tsiTotal,4,'before tier');
equal(after.result.tsiTotal,16,'after tier');
equal(before.result.repasse>after.result.repasse,true,'a flat-price formula is not equivalent at a fee wall');

// A canonical mixed presentation counts once per tray. Manual arithmetic cannot certify its B2.
const mixed: EconomicKitPresentation={id:'mix',product_id:'alfajor',variant_id:null,is_active:true,composition_mode:'composite',commercial_unit_label:'bandeja',conversion_factor:18,components:[{product_id:'alfajor',variant_id:'white',quantity:9},{product_id:'alfajor',variant_id:'dark',quantity:9}]};
const scope=separationEconomicScope(['white','dark'].map((variant_id,i)=>({id:String(i),product_id:'alfajor',variant_id,quantity:72,commercial_group_id:'group',commercial_presentation_id:'mix',commercial_quantity:8,commercial_conversion_factor:9,commercial_unit_label:'bandeja',physical_unit_label:'un'})),mixed);
equal(scope.ready,true,'canonical mixed scope');
if (!scope.ready) throw new Error('mixed scope unavailable');
equal(scope.commercialQuantity,8,'8 trays not 16');
equal(scope.physicalQuantity,144,'144 physical units');
const noB2=buildGeneralEconomicSnapshot({components:[],pendingBlocks:{B2:'Sem configuração própria para kit misto'}});
equal(noB2.blocks.B2.amount,null,'B2 unavailable is not zero');
equal(noB2.blocks.B2.completeness,'PARTIAL','B2 coverage explicitly incomplete');
equal(calculateShopeeAdapterScenario({...input,costPerUnit:0}).scenario.marginCurrent,null,'no known cost, no margin');
console.log('pricingParity: monetary parity, denominators, percent presentation, direct sale, incidence, tiers and mixed kit OK');
