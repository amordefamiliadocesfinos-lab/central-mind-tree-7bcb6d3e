-- D1 / E3.9 integrated shadow projections only, not a deployable migration.
-- Requires account comparison and reversal candidate; no public grants.
BEGIN;
CREATE VIEW fin_settlement_private.reversal_integrity WITH (security_invoker=true) AS
 SELECT r.*,
 (s.movement_id IS NOT NULL AND e.id IS NOT NULL AND m.id IS NOT NULL AND a.id IS NOT NULL
 AND e.lifecycle_status='active' AND NOT e.is_conciliated AND a.is_active
 AND e.type=r.original_direction AND s.direction=r.original_direction
 AND s.entry_id=r.entry_id AND s.account_id=r.account_id AND m.entry_id=r.entry_id AND m.account_id=r.account_id
 AND m.value=s.cash AND m.movement_date=s.movement_date AND r.movement_date>=s.movement_date
 AND s.principal=s.cash AND s.interest=0 AND s.penalty=0 AND s.discount=0 AND s.fee=0 AND s.marketplace_fee=0
 AND NOT EXISTS(SELECT 1 FROM fin_settlement_private.rectifications x WHERE x.movement_id=r.movement_id)
 AND (SELECT sum(x.cash) FROM fin_settlement_private.reversals x WHERE x.movement_id=r.movement_id)<=s.cash) IS TRUE valid
 FROM fin_settlement_private.reversals r
 LEFT JOIN fin_settlement_private.settlements s ON s.movement_id=r.movement_id
 LEFT JOIN public.financial_entries e ON e.id=r.entry_id
 LEFT JOIN public.financial_movements m ON m.id=r.movement_id
 LEFT JOIN public.financial_accounts a ON a.id=r.account_id;
CREATE VIEW fin_settlement_private.reversal_account_comparison WITH (security_invoker=true) AS
 WITH rev AS(SELECT account_id,sum(CASE WHEN original_direction='pagar' THEN cash ELSE -cash END) delta,count(*) FILTER(WHERE NOT valid) invalid
 FROM fin_settlement_private.reversal_integrity GROUP BY account_id)
 SELECT a.account_id,a.legacy_balance,a.signed_delta rectification_delta,coalesce(r.delta,0) reversal_delta,
 CASE WHEN a.invalid_count=0 AND coalesce(r.invalid,0)=0 THEN a.projected_balance+coalesce(r.delta,0) ELSE NULL END projected_balance,
 a.invalid_count+coalesce(r.invalid,0) invalid_count
 FROM fin_settlement_private.account_comparison a LEFT JOIN rev r USING(account_id);
CREATE VIEW fin_settlement_private.reversal_principal_comparison WITH (security_invoker=true) AS
 SELECT o.*,CASE WHEN o.unmapped_movements=0 AND o.explicit_remaining_principal IS NOT NULL
 AND o.remaining_after_reversal BETWEEN 0 AND o.original_value
 AND NOT EXISTS(SELECT 1 FROM fin_settlement_private.reversal_integrity r WHERE r.entry_id=o.entry_id AND NOT r.valid)
 THEN o.remaining_after_reversal ELSE NULL END verified_remaining_principal
 FROM fin_settlement_private.reversal_obligation_comparison o;
-- Date is the reversal's effective date, never the date of the original movement.
CREATE VIEW fin_settlement_private.reversal_cash_comparison WITH (security_invoker=true) AS
 WITH rev AS(SELECT account_id,movement_date,CASE WHEN original_direction='pagar' THEN 'receber' ELSE 'pagar' END direction,
 sum(cash) reversal_cash,count(*) FILTER(WHERE NOT valid) invalid
 FROM fin_settlement_private.reversal_integrity GROUP BY 1,2,3)
 SELECT coalesce(c.account_id,r.account_id) account_id,coalesce(c.movement_date,r.movement_date) movement_date,
 coalesce(c.direction,r.direction) direction,coalesce(c.legacy_cash,0) legacy_cash,
 coalesce(c.effective_cash,0) rectified_cash,coalesce(r.reversal_cash,0) reversal_cash,
 CASE WHEN coalesce(c.invalid_count,0)=0 AND coalesce(r.invalid,0)=0 THEN coalesce(c.effective_cash,0)+coalesce(r.reversal_cash,0) ELSE NULL END projected_cash,
 coalesce(c.invalid_count,0)+coalesce(r.invalid,0) invalid_count
 FROM fin_settlement_private.cash_period_comparison c FULL JOIN rev r USING(account_id,movement_date,direction);
REVOKE ALL ON fin_settlement_private.reversal_integrity,fin_settlement_private.reversal_account_comparison,fin_settlement_private.reversal_principal_comparison,fin_settlement_private.reversal_cash_comparison FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
