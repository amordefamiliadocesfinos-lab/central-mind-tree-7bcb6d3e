-- D1 candidate only: read-side production closing status, never apply to Cloud.
-- Production keeps ownership of closing lifecycle; this view does not update status/closed_at.
CREATE VIEW fin_settlement_private.production_closing_comparison WITH (security_invoker=true) AS
WITH facts AS (
 SELECT l.closing_id,l.financial_entry_id,e.lifecycle_status,e.type,o.original_value,o.legacy_paid,
 o.explicit_principal,o.explicit_remaining_principal,o.unmapped_movements,o.effective_cash,
 CASE WHEN e.lifecycle_status='active' AND e.type='pagar' AND o.original_value>0
 AND o.original_value=round(o.original_value,2) AND o.legacy_paid>=0 AND o.legacy_paid=round(o.legacy_paid,2)
 AND o.unmapped_movements=0 AND o.explicit_principal BETWEEN 0 AND o.original_value
 AND o.explicit_remaining_principal=o.original_value-o.explicit_principal
 AND ((o.explicit_principal=0 AND o.legacy_paid=0 AND o.effective_cash=0)
 OR (o.explicit_principal>0 AND o.legacy_paid>0 AND o.effective_cash>0))
 THEN true ELSE false END AS principal_known
 FROM public.production_closing_financial_entries l
 LEFT JOIN public.financial_entries e ON e.id=l.financial_entry_id
 LEFT JOIN fin_settlement_private.obligation_comparison o ON o.entry_id=e.id
), totals AS (
 SELECT closing_id,count(*) AS link_count,count(DISTINCT financial_entry_id) AS distinct_links,
 count(*) FILTER(WHERE lifecycle_status='active') AS active_count,
 count(*) FILTER(WHERE lifecycle_status='cancelled') AS cancelled_count,
 coalesce(sum(original_value) FILTER(WHERE lifecycle_status='active'),0) AS original_total,
 coalesce(sum(legacy_paid) FILTER(WHERE lifecycle_status='active'),0) AS legacy_paid_total,
 count(*) FILTER(WHERE lifecycle_status='active' AND principal_known) AS known_count,
 count(*) FILTER(WHERE principal_known AND explicit_remaining_principal=0) AS fully_settled_count,
 coalesce(sum(explicit_principal) FILTER(WHERE principal_known),0) AS known_principal,
 coalesce(sum(explicit_remaining_principal) FILTER(WHERE principal_known),0) AS known_remaining
 FROM facts GROUP BY closing_id
)
SELECT *,
 CASE WHEN active_count=0 AND cancelled_count>0 THEN 'revisao_financeira'
 WHEN legacy_paid_total<=0 THEN 'a_pagar' WHEN legacy_paid_total<original_total THEN 'parcialmente_pago' ELSE 'pago' END AS legacy_status,
 CASE WHEN active_count<>link_count OR distinct_links<>link_count OR known_count<>active_count THEN 'revisao_financeira'
 WHEN fully_settled_count=active_count THEN 'pago'
 WHEN known_principal>0 THEN 'parcialmente_pago' ELSE 'a_pagar' END AS candidate_status,
 CASE WHEN active_count=link_count AND distinct_links=link_count AND known_count=active_count THEN known_remaining ELSE NULL END AS explicit_remaining_principal
FROM totals;
REVOKE ALL ON fin_settlement_private.production_closing_comparison FROM PUBLIC,anon,authenticated,service_role;
