import { describe, expect, it } from 'vitest';
import { calculatePostSaleEligibility } from './postSale';

describe('calculatePostSaleEligibility', () => {
  const now = new Date('2026-09-19T12:00:00-03:00');

  it('abre sinal somente para pedido finalizado com entrega já atingida', () => {
    const signal = calculatePostSaleEligibility([
      { id: 'order-1', deliveryDate: '2026-09-18', operationalStatus: 'finalized', status: 'concluido' },
    ], [], now);

    expect(signal.eligible).toBe(true);
    expect(signal.orderId).toBe('order-1');
  });

  it('não abre sinal para entrega futura', () => {
    const signal = calculatePostSaleEligibility([
      { id: 'order-1', deliveryDate: '2026-09-23', operationalStatus: 'finalized', status: 'concluido' },
    ], [], now);

    expect(signal.eligible).toBe(false);
    expect(signal.orderId).toBeNull();
  });

  it('não abre sinal para pedido ainda em preparação', () => {
    const signal = calculatePostSaleEligibility([
      { id: 'order-1', deliveryDate: '2026-09-18', operationalStatus: 'preparing', status: 'pendente' },
    ], [], now);

    expect(signal.eligible).toBe(false);
  });

  it('considera atendido quando Resultado identificado pertence ao mesmo pedido', () => {
    const signal = calculatePostSaleEligibility([
      { id: 'order-1', deliveryDate: '2026-09-18', operationalStatus: 'finalized', status: 'concluido' },
    ], [
      { interactionDate: '2026-09-18T15:00:00-03:00', resultCode: 'CRM-RES-026', postSaleOrderId: 'order-1' },
    ], now);

    expect(signal.eligible).toBe(false);
    expect(signal.orderId).toBe('order-1');
  });

  it('não deixa Resultado identificado de outro pedido encerrar o pedido atual', () => {
    const signal = calculatePostSaleEligibility([
      { id: 'order-b', deliveryDate: '2026-09-11', operationalStatus: 'finalized', status: 'concluido' },
      { id: 'order-a', deliveryDate: '2026-09-10', operationalStatus: 'finalized', status: 'concluido' },
    ], [
      { interactionDate: '2026-09-12T10:00:00-03:00', resultCode: 'CRM-RES-026', postSaleOrderId: 'order-a' },
    ], now);

    expect(signal.eligible).toBe(true);
    expect(signal.orderId).toBe('order-b');
  });

  it('preserva fallback temporal para Resultado legado sem identidade do pedido', () => {
    const signal = calculatePostSaleEligibility([
      { id: 'order-1', deliveryDate: '2026-09-18', operationalStatus: 'finalized', status: 'concluido' },
    ], [
      { interactionDate: '2026-09-18T15:00:00-03:00', resultCode: 'CRM-RES-026' },
    ], now);

    expect(signal.eligible).toBe(false);
    expect(signal.orderId).toBe('order-1');
  });

  it('não deixa um pós-venda antigo cobrir uma entrega nova', () => {
    const signal = calculatePostSaleEligibility([
      { id: 'order-new', deliveryDate: '2026-09-18', operationalStatus: 'finalized', status: 'concluido' },
      { id: 'order-old', deliveryDate: '2026-08-10', operationalStatus: 'finalized', status: 'concluido' },
    ], [
      { interactionDate: '2026-08-12T10:00:00-03:00', resultCode: 'CRM-RES-026' },
    ], now);

    expect(signal.eligible).toBe(true);
    expect(signal.orderId).toBe('order-new');
  });
});

describe('CRM19 — continuidade do pedido vinculado',()=>{
  const now=new Date('2026-12-12T15:00:00Z');
  const older={id:'linked',deliveryDate:'2026-12-10',operationalStatus:'finalized',status:'concluido'};
  const newer={...older,id:'other',deliveryDate:'2026-12-11'};
  it('prefere o pedido explicitamente vinculado em vez do mais recente',()=>{
    expect(calculatePostSaleEligibility([newer,older],[],now,'linked').orderId).toBe('linked');
  });
  it('não substitui pedido vinculado ausente ou em preparação por outro',()=>{
    expect(calculatePostSaleEligibility([newer],[],now,'linked').eligible).toBe(false);
    expect(calculatePostSaleEligibility([newer,{...older,operationalStatus:'preparing'}],[],now,'linked').eligible).toBe(false);
  });
  it('exclui pedido cancelado e data civil inválida',()=>{
    expect(calculatePostSaleEligibility([{...older,status:'cancelado'}],[],now,'linked').eligible).toBe(false);
    expect(calculatePostSaleEligibility([{...older,deliveryDate:'2026-02-30'}],[],now,'linked').eligible).toBe(false);
  });
  it('respeita a data civil de São Paulo na virada UTC',()=>{
    const midnight=new Date('2026-12-12T02:59:00Z');
    expect(calculatePostSaleEligibility([{...older,deliveryDate:'2026-12-12'}],[],midnight,'linked').eligible).toBe(false);
    expect(calculatePostSaleEligibility([{...older,deliveryDate:'2026-12-12'}],[],new Date('2026-12-12T03:00:00Z'),'linked').eligible).toBe(true);
  });
  it('resultado de outro pedido não encerra o acompanhamento vinculado',()=>{
    expect(calculatePostSaleEligibility([older,newer],[{interactionDate:'2026-12-12T12:00:00Z',resultCode:'CRM-RES-026',postSaleOrderId:'other'}],now,'linked').eligible).toBe(true);
    expect(calculatePostSaleEligibility([older,newer],[{interactionDate:'2026-12-12T12:00:00Z',resultCode:'CRM-RES-026',postSaleOrderId:'linked'}],now,'linked').eligible).toBe(false);
  });
});
