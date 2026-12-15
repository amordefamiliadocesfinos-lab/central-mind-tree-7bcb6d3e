import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync('src/components/crm/InboxSaleDialog.tsx', 'utf8');

test('CRM U3: bloqueio síncrono contra duplo envio preserva request key', () => {
  assert.match(source, /if \(saveInFlightRef\.current\) return;/);
  assert.match(source, /saveInFlightRef\.current = true;/);
  assert.match(source, /saveInFlightRef\.current = false;/);
  assert.match(source, /sale_request_key: saleRequestKeyRef\.current/);
});

test('CRM U3: custo secundário falho não transforma venda confirmada em falha de pedido', () => {
  const start = source.indexOf('if (registerLogisticsCost) {\n        try {');
  const end = source.indexOf('const documentResults', start);
  assert.ok(start >= 0 && end > start, 'custo logístico deve ser isolado após a confirmação do Pedido');
  const block = source.slice(start, end);
  assert.match(block, /await upsertOrderLogisticsExpense/);
  assert.match(block, /catch \(logisticsError\)/);
  assert.match(block, /Venda registrada, mas o custo logístico não foi confirmado/);
  assert.match(source.slice(end), /toast\.success\(result\.already_registered/);
});

test('CRM U3: progresso distingue Pedido de finalização secundária', () => {
  assert.match(source, /setSavePhase\('order'\)/);
  assert.match(source, /setSavePhase\('extras'\)/);
  assert.match(source, /Registrando pedido\.\.\./);
  assert.match(source, /Finalizando documentos e custos\.\.\./);
});


const integritySource = readFileSync('src/lib/crm/saleIntegrity.ts', 'utf8');
const { getSaleDiscountBasis, discountForNegotiatedTotal, isSaleDiscountReviewRequired, canReconcileManualOrderResult } =
  await import('data:text/javascript;base64,' + Buffer.from(
    (await import('typescript')).default.transpileModule(integritySource, { compilerOptions: { target: 99, module: 99 } }).outputText,
  ).toString('base64'));

const saleLine = { product_id: 'alfajor', variant_id: 'meio-amargo', quantity: 108,
  commercial_quantity: 6, unit_price: 32, commercial_presentation: { id: 'bandeja18', conversion_factor: 18 } };

test('CRM20: desconto derivado não sobrevive sem revisão a alterações da venda', () => {
  const prior = { ...saleLine, quantity: 90, commercial_quantity: 5 };
  const basis = getSaleDiscountBasis([prior], 0);
  const current = getSaleDiscountBasis([saleLine], 0);
  assert.equal(isSaleDiscountReviewRequired(basis, current, 192, 0, '192', 17.52), true);
  assert.equal(discountForNegotiatedTotal(192, 0, '192'), 0);
  assert.equal(isSaleDiscountReviewRequired(current, current, 192, 0, '192', 0), false);
  assert.equal(isSaleDiscountReviewRequired(current, getSaleDiscountBasis([{ ...saleLine, variant_id: 'branco' }], 0), 192, 0, '192', 0), true);
  assert.equal(isSaleDiscountReviewRequired(current, getSaleDiscountBasis([saleLine], 12), 192, 12, '192', 0), true);
  assert.equal(discountForNegotiatedTotal(192, 0, '208.45'), null);
  assert.equal(discountForNegotiatedTotal(192, 0, '174.48'), 17.52);
  assert.equal(discountForNegotiatedTotal(192, 0, ''), null);
  assert.equal(isSaleDiscountReviewRequired(null, current, 192, 0, '', 0), false);
  assert.equal(isSaleDiscountReviewRequired(current, current, 192, 0, '', 17.52), false);
});

test('CRM20: mesmo fato exige Resultado manual 021, conversa exata e pedido não conflitante', () => {
  const m = { source: 'inbox_canonical_result', result_code: 'CRM-RES-021', conversation_id: 'c1', selection_origin: 'manual' };
  assert.equal(canReconcileManualOrderResult(m, 'c1', 'o1'), true);
  assert.equal(canReconcileManualOrderResult({ ...m, order_id: 'o1' }, 'c1', 'o1'), true);
  assert.equal(canReconcileManualOrderResult({ ...m, order_id: 'o2' }, 'c1', 'o1'), false);
  assert.equal(canReconcileManualOrderResult(m, 'c2', 'o1'), false);
  assert.equal(canReconcileManualOrderResult({ ...m, result_code: 'CRM-RES-020' }, 'c1', 'o1'), false);
  assert.equal(canReconcileManualOrderResult({ ...m, selection_origin: 'unspecified' }, 'c1', 'o1'), false);
  assert.equal(canReconcileManualOrderResult({ ...m, source: 'legacy' }, 'c1', 'o1'), false);
  assert.equal(canReconcileManualOrderResult(null, 'c1', 'o1'), false);
});

test('CRM20: revisão precede a criação do pedido e diálogo é isolado por contato/conversa', () => {
  const page = readFileSync('src/pages/ContatosInbox.tsx', 'utf8');
  assert.match(page, /<InboxSaleDialog\s+key=\{JSON\.stringify\(\[selected\.id, selected\.conversation_id \?\? null\]\)\}/);
  assert.match(source, /setProductSearch\(''\); setOnlyFinishedProducts\(true\);/);
  assert.ok(source.indexOf('if (discountNeedsReview) return') < source.indexOf('const result = await createUnifiedSale('));
  assert.ok(source.indexOf('&& !previousResultChoice) return') < source.indexOf('const result = await createUnifiedSale('));
  assert.match(source, /Novo fato comercial/);
  assert.match(source, /previousResultChoice !== 'new' \? previousResultChoice : null/);
});

test('CRM20: link explícito usa writer existente e não repete a transição ou pagamento', () => {
  const writer = readFileSync('src/lib/crm/attendance.ts', 'utf8');
  const executor = readFileSync('src/lib/crm/externalFactExecutor.ts', 'utf8');
  const sale = readFileSync('src/lib/unifiedSales.ts', 'utf8');
  const linkStart = writer.indexOf('if (input.reconcileOrderResultId) {');
  const linkEnd = writer.indexOf('const nextAction = getCanonicalNextAction', linkStart);
  assert.ok(linkStart >= 0 && linkEnd > linkStart);
  const block = writer.slice(linkStart, linkEnd);
  assert.match(block, /!verifiedOrderId/);
  assert.match(block, /canReconcileManualOrderResult/);
  assert.match(block, /order_link_reconciled_at/);
  assert.match(block, /\.is\('event_metadata->>order_id', null\)/);
  assert.doesNotMatch(block, /\.insert\(|clearCrmNextAction\(|setCrmNextAction\(/);
  assert.match(executor, /reconcileOrderResultId: fact\.eventType === 'order_confirmed' \? reconcileOrderResultId : null/);
  assert.ok(sale.indexOf('catch (orderFactError)') < sale.indexOf('if (receipt)'));
  assert.match(source, /if \(result\.crm_fact_warning\) toast\.warning/);
});
