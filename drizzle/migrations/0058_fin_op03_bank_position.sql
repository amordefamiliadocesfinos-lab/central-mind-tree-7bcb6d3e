-- FIN-OP03 E04.2: bank observations are evidence, not financial movements.
CREATE TABLE public.fin_bank_account_observations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
 observed_on date NOT NULL CHECK (isfinite(observed_on)),
 source text NOT NULL CHECK (length(btrim(source)) BETWEEN 1 AND 500),
 observed_balance numeric NOT NULL CHECK (abs(observed_balance)<=999999999999.99 AND observed_balance=round(observed_balance,2)),
 cutoff_kind text NOT NULL CHECK (cutoff_kind IN ('end_of_day','intraday')),
 recorded_at timestamptz NOT NULL DEFAULT now(),
 recorded_by uuid NOT NULL
);
CREATE INDEX fin_bank_account_observations_latest ON public.fin_bank_account_observations(account_id,observed_on DESC,recorded_at DESC,id DESC);
ALTER TABLE public.fin_bank_account_observations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fin_bank_account_observations FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE FUNCTION public.record_fin_bank_account_observation(
 p_account_id uuid,p_observed_on date,p_source text,p_observed_balance numeric,p_cutoff_kind text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_id uuid; v_today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN
  RAISE EXCEPTION 'bank_position_admin_required' USING ERRCODE='42501';
 END IF;
 IF p_observed_on IS NULL OR NOT isfinite(p_observed_on) OR p_observed_on>v_today
    OR (p_cutoff_kind='end_of_day' AND p_observed_on>=v_today) THEN
  RAISE EXCEPTION 'Informe a data real. Saldo final do dia exige um dia já encerrado.' USING ERRCODE='22023';
 END IF;
 PERFORM 1 FROM public.financial_accounts WHERE id=p_account_id AND type='banco' AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Conta bancária ativa não localizada.' USING ERRCODE='22023'; END IF;
 INSERT INTO public.fin_bank_account_observations(account_id,observed_on,source,observed_balance,cutoff_kind,recorded_by)
 VALUES(p_account_id,p_observed_on,btrim(p_source),p_observed_balance,p_cutoff_kind,auth.uid()) RETURNING id INTO v_id;
 RETURN v_id;
END; $$;
REVOKE ALL ON FUNCTION public.record_fin_bank_account_observation(uuid,date,text,numeric,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_fin_bank_account_observation(uuid,date,text,numeric,text) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.list_fin_bank_account_management() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_result jsonb;
BEGIN
 IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR public.current_app_user_role() IS DISTINCT FROM 'Administrador' THEN
  RAISE EXCEPTION 'bank_position_admin_required' USING ERRCODE='42501';
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.name,b.id),'[]'::jsonb) INTO v_result
 FROM (
  SELECT a.id,a.name,a.current_balance::text AS current_balance,a.balance_opening_date,
   (CASE WHEN o.id IS NOT NULL THEN jsonb_build_object('id',o.id,'observed_on',o.observed_on,'source',o.source,'observed_balance',o.observed_balance::text,
      'cutoff_kind',o.cutoff_kind,'recorded_at',o.recorded_at) END) AS observation,
   CASE WHEN status.reason='comparable' THEN (a.initial_balance+m.net_at_date)::text END AS internal_at_date,
   CASE WHEN status.reason='comparable' THEN (o.observed_balance-a.initial_balance-m.net_at_date)::text END AS difference,
   status.reason AS comparison_status,
   h.total AS observation_count,h.recent AS history
  FROM public.financial_accounts a
  LEFT JOIN LATERAL (SELECT * FROM public.fin_bank_account_observations WHERE account_id=a.id ORDER BY observed_on DESC,recorded_at DESC,id DESC LIMIT 1) o ON true
  CROSS JOIN LATERAL (
   SELECT coalesce(sum(CASE WHEN e.type='receber' THEN m.value WHEN e.type='pagar' THEN -m.value END)
    FILTER(WHERE m.movement_date>=a.balance_opening_date),0) AS net_all,
    coalesce(sum(CASE WHEN e.type='receber' THEN m.value WHEN e.type='pagar' THEN -m.value END)
    FILTER(WHERE m.movement_date>=a.balance_opening_date AND m.movement_date<=o.observed_on),0) AS net_at_date,
    count(*) FILTER(WHERE (m.movement_date IS NULL OR m.movement_date>=a.balance_opening_date) AND
     (m.movement_date IS NULL OR e.type IS NULL OR e.type NOT IN ('receber','pagar') OR m.value IS NULL)) AS invalid
   FROM public.financial_movements m LEFT JOIN public.financial_entries e ON e.id=m.entry_id WHERE m.account_id=a.id
  ) m
  CROSS JOIN LATERAL (SELECT CASE
    WHEN o.id IS NULL THEN 'no_observation'
    WHEN o.cutoff_kind<>'end_of_day' THEN 'intraday'
    WHEN a.balance_opening_date IS NULL OR a.initial_balance IS NULL OR o.observed_on<a.balance_opening_date THEN 'no_baseline'
    WHEN m.invalid<>0 OR a.current_balance IS DISTINCT FROM a.initial_balance+m.net_all THEN 'ledger_drift'
    ELSE 'comparable' END AS reason) status
  CROSS JOIN LATERAL (
    SELECT (SELECT count(*) FROM public.fin_bank_account_observations WHERE account_id=a.id) AS total,
    coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.observed_on DESC,x.recorded_at DESC,x.id DESC),'[]'::jsonb) AS recent
    FROM (SELECT id,observed_on,source,observed_balance::text AS observed_balance,cutoff_kind,recorded_at
     FROM public.fin_bank_account_observations WHERE account_id=a.id ORDER BY observed_on DESC,recorded_at DESC,id DESC LIMIT 30) x
  ) h
  WHERE a.type='banco' AND a.is_active
 ) b;
 RETURN v_result;
END; $$;
REVOKE ALL ON FUNCTION public.list_fin_bank_account_management() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_fin_bank_account_management() TO authenticated;
