import {calculateMercadoLivreAdapterScenario,type MercadoLivreEstimateInput} from './mercadoLivreAdapter';
import {composeEconomicResult} from './composer';
function eq(a:unknown,b:unknown){if(!Object.is(a,b))throw Error(String(a)+' != '+String(b));}
const input:MercadoLivreEstimateInput={orderId:'o',channelAccountId:'account',nominalOrderValue:true,feeBasis:'100',commissionPct:'12.5',fixedFeePerOrder:'4',sourceNote:'hipótese manual'};
const a=calculateMercadoLivreAdapterScenario(input);
eq(a.meta.adapter,'mercado_livre');eq(a.meta.rule.ruleVersion,null);eq(a.scenario.commission,12.5);eq(a.scenario.fixedFee,4);eq(a.scenario.partialFeeSubtotal,16.5);
eq(composeEconomicResult({components:a.components}).blocks.B5.knownNetAmount,16.5);
eq(composeEconomicResult({components:a.components}).blocks.B5.amount,null);
eq(a.components.every(c=>c.block==='B5'),true);
eq(calculateMercadoLivreAdapterScenario({...input,feeBasis:''}).scenario.commission,null);
eq(calculateMercadoLivreAdapterScenario({...input,commissionPct:'101'}).scenario.commission,null);
eq(calculateMercadoLivreAdapterScenario({...input,sourceNote:''}).scenario.partialFeeSubtotal,null);
eq(calculateMercadoLivreAdapterScenario({...input,channelAccountId:null}).scenario.partialFeeSubtotal,null);
eq(calculateMercadoLivreAdapterScenario({...input,commissionPct:'0',fixedFeePerOrder:'0'}).components[0].numericNature,'ESTIMATED');
eq(calculateMercadoLivreAdapterScenario({...input,commissionPct:'',fixedFeePerOrder:''}).scenario.partialFeeSubtotal,null);
eq(calculateMercadoLivreAdapterScenario({...input,feeBasis:'100',commissionPct:'12.5',fixedFeePerOrder:'4',nominalOrderValue:false}).scenario.partialFeeSubtotal,16.5);
console.log('mercadoLivreAdapter OK');
