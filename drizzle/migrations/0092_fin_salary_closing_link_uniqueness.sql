-- FIN-OP #1783: a closing can attribute multiple distinct advances to one employee.
-- Preserve uniqueness for the salary balance and historical untyped links.
-- Preserve the separate UNIQUE(financial_entry_id) constraint.
CREATE UNIQUE INDEX uq_production_closing_financial_employee_balance
ON public.production_closing_financial_entries (closing_id, lower(btrim(employee_name)))
WHERE salary_attribution_kind IS NULL OR salary_attribution_kind = 'balance';
--> statement-breakpoint
DROP INDEX IF EXISTS public.uq_production_closing_financial_employee;
