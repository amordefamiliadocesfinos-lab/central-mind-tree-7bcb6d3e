-- FIN-OP03-E01.3: terms attached to existing salary contacts; operational identity
-- remains in production_salary_contact_links. No duplicate people, closing or cash.
-- Owner decision: issue #1037 comment 7590243846. Effective dates remain unconfirmed.
CREATE TABLE public.financial_salary_terms (
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE RESTRICT,
  revision integer NOT NULL CHECK (revision > 0),
  mode text NOT NULL CHECK (mode IN ('fixed','production')),
  monthly_amount numeric,
  effective_from date CHECK (effective_from IS NULL OR isfinite(effective_from)),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid,
  PRIMARY KEY(contact_id, revision),
  CONSTRAINT financial_salary_terms_amount CHECK (
    (mode='production' AND monthly_amount IS NULL)
    OR (mode='fixed' AND monthly_amount IS NOT NULL AND monthly_amount > 0
        AND monthly_amount <= 999999999999.99 AND monthly_amount=round(monthly_amount,2))
  )
);
ALTER TABLE public.financial_salary_terms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.financial_salary_terms FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.financial_salary_terms TO service_role;
--> statement-breakpoint
DO $seed$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('95b6893f-def8-4d94-86eb-45492437b09e'::uuid, 'ADÃO SALARIO', 'production', NULL::numeric),
    ('1b2944c2-112e-4b11-badf-3b9a0f53bc26'::uuid, 'VIVIANE SALARIO PRODUÇÃO', 'production', NULL::numeric),
    ('280efbab-7789-4b6e-b1fa-4e68ddbf2252'::uuid, 'PRISCILA SALARIO PRODUÇÃO', 'production', NULL::numeric),
    ('698c7da7-7c5c-4d15-a2ed-731ed1a0dded'::uuid, 'TIAGO SALARIO PRODUÇÃO', 'production', NULL::numeric),
    ('befb37fb-3b89-44f5-a802-d4c99f0e5eaa'::uuid, 'CELIVIO NETO SALARIO', 'fixed', 3000::numeric),
    ('a37e6377-1a9f-4201-9902-d4825645d154'::uuid, 'DEIVIDI SALARIO ( GESTOR )', 'fixed', 3000::numeric)
  ) AS seed(contact_id, contact_name, mode, monthly_amount)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.contacts c WHERE c.id=r.contact_id AND c.name=r.contact_name AND c.is_active) THEN
      RAISE EXCEPTION 'salary_terms_contact_identity_changed: %',r.contact_name;
    END IF;
    INSERT INTO public.financial_salary_terms(contact_id,revision,mode,monthly_amount)
    VALUES(r.contact_id,1,r.mode,r.monthly_amount);
  END LOOP;
END $seed$;
--> statement-breakpoint
CREATE FUNCTION public.list_financial_salary_terms()
RETURNS TABLE (
  contact_id uuid, contact_name text, employee_user_id uuid, employee_name text,
  revision integer, mode text, monthly_amount numeric, effective_from date,
  currently_effective boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated'
    OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN
    RAISE EXCEPTION 'salary_terms_admin_required' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
  SELECT t.contact_id,c.name,l.employee_user_id,u.name,t.revision,t.mode,t.monthly_amount,t.effective_from,
    COALESCE(t.effective_from <= (now() AT TIME ZONE 'America/Sao_Paulo')::date AND NOT EXISTS(
      SELECT 1 FROM public.financial_salary_terms n
      WHERE n.contact_id=t.contact_id
        AND n.effective_from <= (now() AT TIME ZONE 'America/Sao_Paulo')::date
        AND (n.effective_from,n.revision) > (t.effective_from,t.revision)
    ),false)
  FROM public.financial_salary_terms t
  JOIN public.contacts c ON c.id=t.contact_id AND c.is_active
  LEFT JOIN public.production_salary_contact_links l ON l.contact_id=t.contact_id
  LEFT JOIN public.app_users u ON u.id=l.employee_user_id AND u.is_active
  ORDER BY c.name,t.revision DESC;
END;
$function$;
REVOKE ALL ON FUNCTION public.list_financial_salary_terms() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_financial_salary_terms() TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.record_financial_salary_terms(
  p_contact_id uuid, p_expected_revision integer, p_mode text,
  p_monthly_amount numeric, p_effective_from date
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_last public.financial_salary_terms%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated'
    OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN
    RAISE EXCEPTION 'salary_terms_admin_required' USING ERRCODE='42501';
  END IF;
  IF p_mode IS NULL OR p_mode NOT IN ('fixed','production')
    OR p_effective_from IS NULL OR NOT isfinite(p_effective_from)
    OR (p_mode='fixed' AND (p_monthly_amount IS NULL OR p_monthly_amount<=0
       OR p_monthly_amount>999999999999.99 OR p_monthly_amount<>round(p_monthly_amount,2)))
    OR (p_mode='production' AND p_monthly_amount IS NOT NULL) THEN
    RAISE EXCEPTION 'salary_terms_invalid' USING ERRCODE='22023';
  END IF;
  -- Existing contact is the single identity. Serialize only changes to this contact.
  PERFORM 1 FROM public.contacts c WHERE c.id=p_contact_id AND c.is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'salary_terms_contact_not_found'; END IF;
  SELECT * INTO v_last FROM public.financial_salary_terms
  WHERE contact_id=p_contact_id ORDER BY revision DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'salary_terms_not_configured'; END IF;
  IF v_last.mode=p_mode AND v_last.monthly_amount IS NOT DISTINCT FROM p_monthly_amount
    AND v_last.effective_from=p_effective_from THEN
    RETURN jsonb_build_object('revision',v_last.revision,'unchanged',true);
  END IF;
  IF p_expected_revision IS DISTINCT FROM v_last.revision THEN
    RAISE EXCEPTION 'salary_terms_revision_changed';
  END IF;
  INSERT INTO public.financial_salary_terms(contact_id,revision,mode,monthly_amount,effective_from,recorded_by)
  VALUES(p_contact_id,v_last.revision+1,p_mode,p_monthly_amount,p_effective_from,auth.uid());
  RETURN jsonb_build_object('revision',v_last.revision+1,'unchanged',false);
END;
$function$;
REVOKE ALL ON FUNCTION public.record_financial_salary_terms(uuid,integer,text,numeric,date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_financial_salary_terms(uuid,integer,text,numeric,date) TO authenticated;
