import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const sql = readFileSync(fileURLToPath(new URL('../../../drizzle/migrations/0100_fin_rc01_c_new_shopee_receivable_candidate.sql', import.meta.url)), 'utf8');

test('SQL candidate is a single transaction RPC with order lock and existing uniqueness', () => {
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.fin_rc01_c_admit_new_shopee_receivable_v1/);
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /FOR UPDATE/);
  assert.match(sql, /FROM public\.financial_entries/);
  assert.match(sql, /parent_entry_id IS NULL/);
});
test('SQL candidate does not write cash, bank or settlement', () => {
  assert.doesNotMatch(sql, /INSERT\s+INTO\s+public\.(financial_movements|marketplace_settlements|marketplace_settlement_orders)/i);
  assert.match(sql, /'cash_movement_created',false/);
  assert.match(sql, /value_paid, due_date|value_paid,due_date/);
});
test('SQL candidate requires finance approval and rejects historical cutoff', () => {
  assert.match(sql, /current_app_user_role\(\)/);
  assert.match(sql, /finance_approved/);
  assert.match(sql, /2026-12-19 00:00:00\+00/);
  assert.match(sql, /blocked_existing_cancelled/);
  assert.match(sql, /REVOKE ALL/);
});
