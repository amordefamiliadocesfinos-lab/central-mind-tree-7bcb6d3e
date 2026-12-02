import { describe, expect, it } from 'vitest';
import { evaluatePostSaleApproach, getPostSaleDeliveryReview, type PostSaleApproachContext } from './postSaleApproach';
import type { PostSaleEligibilitySignal } from './postSale';

const eligible: PostSaleEligibilitySignal = {
  eligible: true,
  orderId: 'order-1',
  deliveryDate: '2026-09-18',
  reason: 'Pedido elegível para pós-venda.',
};

const notEligible: PostSaleEligibilitySignal = {
  eligible: false,
  orderId: 'order-1',
  deliveryDate: '2026-09-18',
  reason: 'Pós-venda já realizado.',
};

const baseContext: PostSaleApproachContext = {
  optOut: false,
  conversationState: 'concluido',
  needsReply: false,
  lastInboundAt: '2026-09-10T10:00:00Z',
  lastOutboundAt: '2026-09-10T10:05:00Z',
};

describe('evaluatePostSaleApproach', () => {
  it('libera preparação quando há pós-venda elegível e nenhum conflito operacional', () => {
    expect(evaluatePostSaleApproach(eligible, baseContext).allowed).toBe(true);
  });

  it('bloqueia quando o pós-venda não está elegível', () => {
    expect(evaluatePostSaleApproach(notEligible, baseContext).allowed).toBe(false);
  });

  it('bloqueia abordagem proativa com opt-out comercial', () => {
    const decision = evaluatePostSaleApproach(eligible, { ...baseContext, optOut: true });
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toContain('opt-out');
  });

  it('bloqueia quando existe inbound atual ainda não respondido', () => {
    const decision = evaluatePostSaleApproach(eligible, {
      ...baseContext,
      lastInboundAt: '2026-09-19T10:05:00Z',
      lastOutboundAt: '2026-09-19T10:00:00Z',
    });
    expect(decision.allowed).toBe(false);
  });

  it('bloqueia qualquer alias canônico de estado aguardando cliente', () => {
    for (const state of ['aguardando_cliente', 'aguardando_resposta', 'retornar_em', 'awaiting_response', 'waiting_customer']) {
      expect(evaluatePostSaleApproach(eligible, { ...baseContext, conversationState: state }).allowed).toBe(false);
    }
  });
});

describe('R04 — revisão contextual de entrega', () => {
  const inbound = (content: string, createdAt = '2026-09-19T15:00:00Z') => ({ direction: 'inbound', content, createdAt });
  for (const text of ['Ainda não recebi', 'A entrega está atrasada', 'A transportadora fará a reentrega', 'A caixa chegou danificada', 'Veio com avaria']) {
    it('mantém revisão diante de ' + text, () => {
      const messages = [inbound(text), { ...inbound('Vou conferir'), direction: 'outbound' }];
      expect(getPostSaleDeliveryReview(eligible, messages)).toContain('não comprova recebimento');
      expect(evaluatePostSaleApproach(eligible, { ...baseContext, messages }).allowed).toBe(false);
    });
  }
  it('não confunde relato anterior à data com conflito posterior', () => {
    expect(getPostSaleDeliveryReview(eligible, [inbound('Não recebi', '2026-09-18T02:00:00Z')])).toBeNull();
  });
  it('considera relato na data civil local', () => {
    expect(getPostSaleDeliveryReview(eligible, [inbound('Não recebi', '2026-09-18T03:00:00Z')])).not.toBeNull();
  });
  it('não transforma agradecimento ou informação de recebimento em Resultado', () => {
    expect(getPostSaleDeliveryReview(eligible, [inbound('Chegou, obrigado!')])).toBeNull();
    expect(getPostSaleDeliveryReview(eligible, [inbound('A entrega atrasou'), inbound('Chegou, obrigado!')])).not.toBeNull();
  });
  it('não usa outbound ou áudio não transcrito como relato', () => {
    expect(getPostSaleDeliveryReview(eligible, [{ ...inbound('A entrega está atrasada'), direction: 'outbound' }, { ...inbound('Não recebi'), contentAvailability: 'audio_untranscribed' }])).toBeNull();
  });
  it('não cria elegibilidade nem inventa conflito sem fonte', () => {
    expect(getPostSaleDeliveryReview(notEligible, [inbound('Não recebi')])).toBeNull();
    expect(getPostSaleDeliveryReview(eligible, [])).toBeNull();
  });
});
