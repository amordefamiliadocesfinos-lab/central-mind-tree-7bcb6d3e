import { reconcileEconomicPrediction } from './reconciliation.ts';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error('economic-engine/reconciliation.test: ' + message);
}

function equal(actual: unknown, expected: unknown, message: string) {
  assert(Object.is(actual, expected), message + ': esperado ' + String(expected) + ', recebido ' + String(actual));
}

const singleOrder = reconcileEconomicPrediction({
  predictedRepasse: 64.73,
  orderGross: 97.85,
  settlementOrderGross: 97.85,
  settlementOrderFee: 0,
  settlementOrderNet: 97.85,
  settlementGross: 97.85,
  settlementFee: 33.12,
  settlementNet: 64.73,
  settlementOrderCount: 1,
  financialGrossRealized: 97.85,
  financialNetEvidence:{amount:64.73,movementIds:['receipt','fee']},
  financialConciliated: true,
  financialAttributionComplete: true,
});
equal(singleOrder.status, 'reconciled', 'settlement de um Pedido deve permitir reconciliação completa');
equal(singleOrder.observedNet, 64.73, 'líquido externo deve vir do settlement único');
equal(singleOrder.financialNet, 64.73, 'líquido financeiro atribuível deve coincidir com settlement único');
equal(singleOrder.predictedVsFinancialDelta, 0, 'previsão igual ao real deve ter delta zero');

const multiOrderWithoutAllocation = reconcileEconomicPrediction({
  predictedRepasse: 64.73,
  orderGross: 97.85,
  settlementOrderGross: 97.85,
  settlementOrderFee: 0,
  settlementOrderNet: 97.85,
  settlementGross: 300,
  settlementFee: 50,
  settlementNet: 250,
  settlementOrderCount: 3,
  financialGrossRealized: 97.85,
  financialConciliated: true,
  financialAttributionComplete: true,
});
equal(multiOrderWithoutAllocation.status, 'partial', 'settlement multi-Pedido sem rateio deve ser parcial');
equal(multiOrderWithoutAllocation.observedNet, null, 'não deve inventar líquido por Pedido');
equal(multiOrderWithoutAllocation.financialNet, null, 'não deve inventar líquido financeiro por Pedido');
assert(multiOrderWithoutAllocation.pending.includes('observed_net_allocation'), 'deve explicitar rateio externo pendente');
assert(multiOrderWithoutAllocation.pending.includes('financial_net_allocation'), 'deve explicitar rateio financeiro pendente');

const allocatedOrder = reconcileEconomicPrediction({
  predictedRepasse: 64.73,
  orderGross: 97.85,
  settlementOrderGross: 97.85,
  settlementOrderFee: 33.1,
  settlementOrderNet: 64.75,
  settlementGross: 300,
  settlementFee: 50,
  settlementNet: 250,
  settlementOrderCount: 3,
  financialGrossRealized: 97.85,
  financialNetEvidence:{amount:64.75,movementIds:['allocated-receipt','allocated-fee']},
  financialConciliated: true,
  financialAttributionComplete: true,
});
equal(allocatedOrder.status, 'reconciled', 'líquido explicitamente alocado por Pedido deve reconciliar');
equal(allocatedOrder.observedNet, 64.75, 'deve preservar líquido alocado');
equal(allocatedOrder.predictedVsObservedDelta, 0.02, 'delta deve ser arredondado a centavos');

const noFinancial = reconcileEconomicPrediction({
  predictedRepasse: 64.73,
  orderGross: 97.85,
  settlementOrderGross: 97.85,
  settlementOrderFee: 33.12,
  settlementOrderNet: 64.73,
  settlementGross: 97.85,
  settlementFee: 33.12,
  settlementNet: 64.73,
  settlementOrderCount: 1,
  financialGrossRealized: null,
  financialConciliated: false,
  financialAttributionComplete: true,
});
equal(noFinancial.status, 'partial', 'observado externo sem conciliação financeira deve ser parcial');
assert(noFinancial.pending.includes('financial_reconciliation'), 'financeiro pendente deve ser explícito');

const incompleteFinancialAttribution = reconcileEconomicPrediction({
  predictedRepasse: 64.73,
  orderGross: 97.85,
  settlementOrderGross: 97.85,
  settlementOrderFee: 33.12,
  settlementOrderNet: 64.73,
  settlementGross: 97.85,
  settlementFee: 33.12,
  settlementNet: 64.73,
  settlementOrderCount: 1,
  financialGrossRealized: 97.85,
  financialConciliated: true,
  financialAttributionComplete: false,
});
equal(incompleteFinancialAttribution.status, 'partial', 'atribuição financeira incompleta deve impedir reconciliação total');
equal(incompleteFinancialAttribution.financialNet, null, 'líquido financeiro não pode ser inventado');
assert(incompleteFinancialAttribution.pending.includes('financial_attribution'), 'atribuição financeira deve ficar pendente');

console.log('economic-engine/reconciliation.test: OK');

const explicit={predictedRepasse:95,orderGross:100,settlementOrderGross:100,settlementOrderFee:5,settlementOrderNet:95,settlementGross:100,settlementFee:5,settlementNet:95,settlementOrderCount:1,financialGrossRealized:null,financialCashObserved:100,financialConciliated:true,financialAttributionComplete:true};
const unsupported=reconcileEconomicPrediction(explicit);
equal(unsupported.financialNet,null,'repasse e quitação não constituem evidência independente de líquido');
equal(unsupported.financialCashObserved,100,'subtotal de caixa separado');
equal(unsupported.status,'partial','não declarar conciliação por coincidência');
const divergent=reconcileEconomicPrediction({...explicit,financialNetEvidence:{amount:94,movementIds:['m']}});
equal(divergent.financialNet,94,'preservar valor financeiro divergente');
equal(divergent.observedVsFinancialDelta,-1,'diferença independente');
equal(divergent.status,'partial','divergência não reconciliada');
assert(divergent.pending.includes('financial_net_divergence'),'explicitar divergência');
for(const evidence of [{amount:95,movementIds:[]},{amount:95,movementIds:['m','m']},{amount:95.001,movementIds:['m']}])equal(reconcileEconomicPrediction({...explicit,financialNetEvidence:evidence}).financialNet,null,'evidência inválida');
