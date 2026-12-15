import test from 'node:test';
import assert from 'node:assert/strict';
import { freightMargin } from './freightMargin.ts';

test('preserva a cobrança e demonstra economia, perda ou equilíbrio em centavos', () => {
  assert.equal(freightMargin(61.26, 54.27), 6.99);
  assert.equal(freightMargin(54.27, 61.26), -6.99);
  assert.equal(freightMargin(54.27, 54.27), 0);
  assert.equal(freightMargin(0, 30.71), -30.71);
});
test('custo desconhecido ou inválido não se transforma em margem positiva', () => {
  assert.equal(freightMargin(61.26, null), null);
  assert.equal(freightMargin(61.26, undefined), null);
  assert.equal(freightMargin(61.26, -1), null);
  assert.equal(freightMargin(NaN, 0), null);
  assert.equal(freightMargin(61.26, 0), 61.26);
});
