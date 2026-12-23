import {describe,it,expect} from 'vitest';
import {escrowMarginSignal,type EscrowForecastRecord} from './shopeeEscrowForecast';
const record=(net:number)=>({status:'observed',observation:{status:'escrow_observed_not_settled',orderId:'a',platformEscrowCents:net,commercialGrossCents:10000,observedAt:'2026-12-23T12:00:00Z'}} as EscrowForecastRecord);
describe('sinal de margem gerencial sobre escrow',()=>{
 it('classifica abaixo, exatamente na meta e acima sem declarar lucro',()=>{
  const o={a:record(10000)};
  expect(escrowMarginSignal('a',o,70.01)).toMatchObject({state:'below_target',balanceCents:2999});
  expect(escrowMarginSignal('a',o,70)).toMatchObject({state:'at_or_above_partial',balanceCents:3000,marginPct:30});
  expect(escrowMarginSignal('a',o,50)).toMatchObject({state:'at_or_above_partial',marginPct:50});
  expect(escrowMarginSignal('a',o,120)).toMatchObject({state:'below_target',balanceCents:-2000,marginPct:-20});
 });
 it('não assume B1 zero, não atribui margem a escrow zero, não aceita pedido sem identidade',()=>{
  expect(escrowMarginSignal('a',{a:record(10000)},null)).toMatchObject({state:'unavailable',marginPct:null,balanceCents:null});
  expect(escrowMarginSignal('a',{a:record(0)},22)).toMatchObject({state:'zero_net',marginPct:null,balanceCents:-2200});
  expect(escrowMarginSignal('b',{b:record(10000)},70).state).toBe('unavailable');
  expect(escrowMarginSignal('a',{},70).state).toBe('unavailable');
 });
});
