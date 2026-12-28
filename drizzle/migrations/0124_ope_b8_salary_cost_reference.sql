-- OPE B8-R2: confirmed remuneration and operational reference are different facts.
-- Read-only narrow projection of canonical payroll. No financial or production writes.
CREATE OR REPLACE FUNCTION ope_economic_private.salary_cost_reference(p_month date)
RETURNS TABLE(closing_id uuid,competence_start date,contact_id uuid,name text,mode text,gross text,settled_source text,process_reference text,source_count bigint,conflict boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $b8_salary$
BEGIN
 IF auth.uid() IS NULL OR NOT public.fin_mc_can_access('10000000-0000-4000-8000-000000000001'::uuid,false)
 OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE auth_user_id=auth.uid() AND is_active AND role='Administrador')
 THEN RAISE EXCEPTION 'Consulta disponível ao gestor financeiro'; END IF;
 IF p_month IS NULL OR NOT isfinite(p_month) OR p_month<>date_trunc('month',p_month)::date THEN RAISE EXCEPTION 'Competência inválida'; END IF;
 RETURN QUERY
 WITH assessments AS (
  SELECT a.closing_id,a.competence_start,a.plan,a.complements
  FROM public.production_salary_assessments a JOIN public.production_closings c ON c.id=a.closing_id
  WHERE a.competence_start>=p_month AND a.competence_start<(p_month+interval '1 month')::date
  AND c.status IN ('a_pagar','parcialmente_pago','pago','fechado_sem_valor')
 ), base AS (
  SELECT a.closing_id,a.competence_start,z->>'contact_id' contact,z->>'name' label,z->>'mode' salary_mode,(z->>'gross')::numeric gross
  FROM assessments a CROSS JOIN LATERAL jsonb_array_elements(a.plan->'rows') z
  UNION ALL
  SELECT a.closing_id,a.competence_start,z->>'contact_id',z->>'name',z->>'mode',(z->>'amount')::numeric
  FROM assessments a CROSS JOIN LATERAL jsonb_array_elements(a.complements) h
  CROSS JOIN LATERAL jsonb_array_elements(h->'plan'->'rows') z WHERE (z->>'amount')::numeric>0
 ), payroll AS (
  SELECT b.closing_id,b.competence_start,b.contact::uuid contact_id,min(b.label) label,min(b.salary_mode) salary_mode,sum(b.gross) gross,
    count(DISTINCT b.salary_mode)<>1 OR bool_or(b.gross IS NULL OR b.gross<0) bad
  FROM base b GROUP BY b.closing_id,b.competence_start,b.contact
 )
 SELECT p.closing_id,p.competence_start,p.contact_id,p.label,p.salary_mode,p.gross::text,
   coalesce(s.amount,0)::text,coalesce(o.amount,0)::text,coalesce(o.n,0),
   (p.bad OR p.contact_id IS NULL OR coalesce(s.bad,false) OR coalesce(s.amount,0)<>p.gross OR coalesce(o.bad,false)
   OR (SELECT count(*) FROM public.production_salary_contact_links l WHERE l.contact_id=p.contact_id)>1
   OR EXISTS(SELECT 1 FROM assessments a WHERE a.closing_id<>p.closing_id AND a.competence_start=p.competence_start))
 FROM payroll p
 LEFT JOIN LATERAL (
  SELECT sum(l.salary_attributed_value) amount,
   bool_or(f.lifecycle_status IS DISTINCT FROM 'active' OR f.type IS DISTINCT FROM 'pagar'
    OR l.salary_attributed_value IS NULL OR l.salary_attributed_value<0 OR l.salary_attributed_value>f.value
    OR f.order_id IS NOT NULL OR f.purchase_order_id IS NOT NULL OR f.external_freight_purchase_order_id IS NOT NULL
    OR EXISTS(SELECT 1 FROM public.financial_order_links x WHERE x.financial_entry_id=f.id)
    OR EXISTS(SELECT 1 FROM public.economic_financial_attributions x WHERE x.financial_entry_id=f.id)
    OR EXISTS(SELECT 1 FROM public.economic_dispatch_route_sources x WHERE x.financial_entry_id=f.id)
    OR EXISTS(SELECT 1 FROM public.production_closing_financial_entries x WHERE x.financial_entry_id=l.financial_entry_id AND x.id<>l.id)) bad
  FROM public.production_closing_financial_entries l JOIN public.financial_entries f ON f.id=l.financial_entry_id
   AND f.context_id='10000000-0000-4000-8000-000000000001'::uuid
  WHERE l.closing_id=p.closing_id AND f.contact_id=p.contact_id
 ) s ON true
 LEFT JOIN LATERAL (
  SELECT round(sum(x.total_value),2) amount,count(*) n,
    bool_or(x.total_value IS NULL OR x.total_value<0) bad
  FROM public.production_closing_sources x
  WHERE x.closing_id=p.closing_id AND EXISTS(SELECT 1 FROM public.production_salary_contact_links l WHERE l.contact_id=p.contact_id AND l.employee_user_id=x.employee_user_id)
 ) o ON true
 ORDER BY p.competence_start,p.label,p.contact_id;
END $b8_salary$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION ope_economic_private.salary_cost_reference(date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION ope_economic_private.salary_cost_reference(date) TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.ope_b8_salary_cost_reference(p_month date)
RETURNS TABLE(closing_id uuid,competence_start date,contact_id uuid,name text,mode text,gross text,settled_source text,process_reference text,source_count bigint,conflict boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $b8_salary_wrapper$
 SELECT * FROM ope_economic_private.salary_cost_reference(p_month)
$b8_salary_wrapper$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.ope_b8_salary_cost_reference(date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.ope_b8_salary_cost_reference(date) TO authenticated;
