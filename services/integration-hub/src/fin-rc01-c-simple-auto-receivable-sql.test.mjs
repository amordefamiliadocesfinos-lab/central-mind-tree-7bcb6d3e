import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const sql = readFileSync(new URL('../../../drizzle/migrations/0105_fin_rc01_c_simple_auto_receivable.sql', import.meta.url), 'utf8');

test('0105 is only an AFTER INSERT orders trigger, never historical UPDATE/backfill', () => {
  assert.match(sql, /AFTER INSERT ON public\.orders/);
  assert.match(sql, /TG_OP <> 'INSERT'/);
  assert.doesNotMatch(sql, /UPDATE public\.orders|UPDATE public\.financial_entries|INSERT INTO public\.financial_movements/i);
});
test('admission is based on canonical order and seller identity, not self-attested JSON', () => {
  assert.match(sql, /NEW\.channel IS DISTINCT FROM 'shopee'/);
  assert.match(sql, /NEW\.sale_origin IS DISTINCT FROM 'shopee_open_platform'/);
  assert.match(sql, /NEW\.channel_account_id/);
  assert.match(sql, /NEW\.order_number/);
  assert.match(sql, /v_account\.platform_id/);
  assert.doesNotMatch(sql, /commercial_obligation_confirmed|finance_approved|p_evidence/);
});
test('D+21 and no cash posting; preserves existing including cancelled', () => {
  assert.match(sql, /created_at AT TIME ZONE 'America\/Sao_Paulo'/);
  assert.match(sql, /::date \+ 21/);
  assert.match(sql, /ON CONFLICT \(order_id\)/);
  assert.match(sql, /DO NOTHING/);
  assert.match(sql, /NEW\.created_at < '2026-12-19/);
  assert.match(sql, /NEW\.payment_status IS DISTINCT FROM 'pendente'/);
  assert.match(sql, /NEW\.total_value IS DISTINCT FROM round\(NEW\.total_value,2\)/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.fin_rc01_c_admit_new_shopee_receivable_v1\(uuid,jsonb\) FROM authenticated/);
});
