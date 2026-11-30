-- Export the real candidate projections together, preserving SQL decimals as text.
-- Fixture only. No production access or changes to the candidate views.
SELECT json_build_object(
 'obligations',(SELECT coalesce(json_agg(row_to_json(r) ORDER BY r.entry_id),'[]'::json)
 FROM (SELECT o.entry_id,o.original_value::text,o.legacy_paid::text,o.explicit_principal::text,
 o.unmapped_movements::text,o.explicit_remaining_principal::text,o.effective_cash::text,e.type
 FROM fin_settlement_private.obligation_comparison o JOIN public.financial_entries e ON e.id=o.entry_id) r),
 'movements',(SELECT coalesce(json_agg(row_to_json(r) ORDER BY r.movement_id),'[]'::json)
 FROM (SELECT m.movement_id,m.entry_id,m.account_id,m.movement_date,m.legacy_cash::text,m.effective_cash::text,e.type
 FROM fin_settlement_private.movement_comparison m JOIN public.financial_entries e ON e.id=m.entry_id) r),
 'accounts',(SELECT coalesce(json_agg(row_to_json(r) ORDER BY r.account_id),'[]'::json)
 FROM (SELECT c.account_id,c.legacy_balance::text,c.signed_delta::text,c.projected_balance::text,c.invalid_count::text,a.is_active
 FROM fin_settlement_private.account_comparison c JOIN public.financial_accounts a ON a.id=c.account_id) r),
 'periods',(SELECT coalesce(json_agg(row_to_json(r) ORDER BY r.movement_date,r.account_id,r.direction),'[]'::json)
 FROM (SELECT movement_date,account_id,direction,legacy_cash::text,effective_cash::text,cash_delta::text,
 movement_count::text,unmapped_principal_count::text,invalid_count::text
 FROM fin_settlement_private.cash_period_comparison) r)
);
