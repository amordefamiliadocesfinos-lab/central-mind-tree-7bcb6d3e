-- FIN-PD E01.5: edit opening of an existing personal cash account; never create financial facts.
CREATE TABLE fin_mc_private.personal_opening_audit (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 context_id uuid NOT NULL,
 account_id uuid NOT NULL,
 actor_id uuid NOT NULL,
 old_initial numeric NOT NULL,
 old_opening date NOT NULL,
 old_balance numeric NOT NULL,
 new_initial numeric NOT NULL,
 new_opening date NOT NULL,
 new_balance numeric NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE fin_mc_private.personal_opening_audit ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON fin_mc_private.personal_opening_audit FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE FUNCTION public.fin_mc_personal_edit_opening_v1(p_context uuid,p_account uuid,p_expected_initial numeric,p_expected_opening date,p_initial numeric,p_opening date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a public.financial_accounts%ROWTYPE; net numeric; result_balance numeric;
BEGIN
 PERFORM fin_mc_private.personal_catalog_owner(p_context);
 IF p_account IS NULL OR p_expected_initial IS NULL OR p_expected_opening IS NULL OR p_initial IS NULL
 OR p_initial::text IN ('NaN','Infinity','-Infinity') OR abs(p_initial)>999999999999.99 OR trunc(p_initial,2)<>p_initial
 OR p_opening IS NULL OR NOT isfinite(p_opening) OR p_opening>(now() AT TIME ZONE 'America/Sao_Paulo')::date
 THEN RAISE EXCEPTION 'Saldo ou data inválidos' USING ERRCODE='22023'; END IF;
 -- Same lock order as the existing importer; the opening and ledger cannot race.
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 SELECT * INTO a FROM public.financial_accounts WHERE context_id=p_context AND id=p_account AND is_active AND type IN ('banco','caixa') FOR UPDATE;
 IF NOT FOUND OR a.balance_opening_date IS NULL THEN RAISE EXCEPTION 'Conta indisponível para edição' USING ERRCODE='42501'; END IF;
 IF a.initial_balance IS NOT DISTINCT FROM p_initial AND a.balance_opening_date IS NOT DISTINCT FROM p_opening THEN
  RETURN jsonb_build_object('context_id',p_context,'account_id',p_account,'initial_balance',a.initial_balance::text,'opening_date',a.balance_opening_date,'current_balance',a.current_balance::text,'changed',false);
 END IF;
 IF a.initial_balance IS DISTINCT FROM p_expected_initial OR a.balance_opening_date IS DISTINCT FROM p_expected_opening THEN
  RAISE EXCEPTION 'Abertura alterada; atualize a conta' USING ERRCODE='40001';
 END IF;
 -- An edit must not absorb already recorded movements or unrecorded legacy adjustments.
 IF EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.context_id=p_context AND m.account_id=p_account AND (m.movement_date IS NULL OR m.movement_date<greatest(a.balance_opening_date,p_opening))) THEN
  RAISE EXCEPTION 'A data de abertura não pode excluir movimentos registrados' USING ERRCODE='22023';
 END IF;
 SELECT coalesce(sum(CASE WHEN e.type='receber' THEN m.value ELSE -m.value END),0) INTO net
 FROM public.financial_movements m JOIN public.financial_entries e ON e.context_id=m.context_id AND e.id=m.entry_id
 WHERE m.context_id=p_context AND m.account_id=p_account;
 IF a.current_balance IS DISTINCT FROM a.initial_balance+net THEN RAISE EXCEPTION 'Saldo anterior não corresponde aos movimentos; conferir' USING ERRCODE='22023'; END IF;
 result_balance:=p_initial+net;
 UPDATE public.financial_accounts SET initial_balance=p_initial,balance_opening_date=p_opening,current_balance=result_balance,updated_at=now()
 WHERE context_id=p_context AND id=p_account;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE context_id=p_context AND id=p_account AND initial_balance=p_initial AND balance_opening_date=p_opening AND current_balance=result_balance)
 THEN RAISE EXCEPTION 'Contraprova de abertura divergente'; END IF;
 INSERT INTO fin_mc_private.personal_opening_audit(context_id,account_id,actor_id,old_initial,old_opening,old_balance,new_initial,new_opening,new_balance)
 VALUES(p_context,p_account,auth.uid(),a.initial_balance,a.balance_opening_date,a.current_balance,p_initial,p_opening,result_balance);
 RETURN jsonb_build_object('context_id',p_context,'account_id',p_account,'initial_balance',p_initial::text,'opening_date',p_opening,'current_balance',result_balance::text,'changed',true);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fin_mc_personal_edit_opening_v1(uuid,uuid,numeric,date,numeric,date) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fin_mc_personal_edit_opening_v1(uuid,uuid,numeric,date,numeric,date) TO authenticated;
