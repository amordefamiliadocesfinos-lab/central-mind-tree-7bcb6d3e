-- Optional extension of the existing G3 regression, within its rollback transaction.
-- The original corporate scenario has already been verified against migrations.
ALTER TABLE public.financial_entries ADD COLUMN parent_entry_id uuid REFERENCES public.financial_entries(id) ON DELETE SET NULL;
\ir ../../docs/architecture/proposals/FIN_MC_E01_TRANSITION_A_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_CONTEXT_FOUNDATION_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_MC_E01_BANK_INTERNAL_SCOPE_NAO_APLICAR.sql
-- Two synthetic contexts share the same engine but never the same financial facts.
INSERT INTO public.financial_contexts(id,name,model,policy) VALUES ('10000000-0000-4000-8000-000000000002','Family fixture','family','standard');
INSERT INTO public.financial_accounts(id,name,type,is_active,current_balance,initial_balance,balance_opening_date,updated_at,context_id)
VALUES ('30000000-0000-4000-8000-000000000002','Family bank','banco',true,100,100,current_date-30,now(),'10000000-0000-4000-8000-000000000002');
INSERT INTO public.financial_entries(id,context_id,type,description,value,due_date,account_id)
VALUES ('50000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','receber','Family independent fact',18.12,current_date-3,NULL);
DO $scope$
DECLARE actor uuid; b uuid:='00000000-0000-0000-0000-000000000012'; family uuid:='30000000-0000-4000-8000-000000000002';
 d date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date-3; bal numeric; res jsonb; rows jsonb; h text; new_entry uuid;
BEGIN
 SELECT auth_user_id INTO actor FROM public.app_admin_capabilities WHERE capability='finance_g3_owner';
 PERFORM set_config('fixture.uid',actor::text,true);
 SELECT current_balance INTO bal FROM public.financial_accounts WHERE id=b;
 h:=fin_e3_card_private.statement_hash(b,d,18.12,'receber','Corporate independent fact','MC-CORP-1');
 rows:=jsonb_build_array(jsonb_build_object('mode','new','type','receber','value','18.12','movement_date',d,'description','Corporate independent fact','external_id','MC-CORP-1','hash',h));
 res:=public.fin_e3_import_statement_batch_v1(b,'mc-test.ofx','ofx',rows);
 new_entry:=(res#>>'{rows,0,entry_id}')::uuid;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>bal+18.12
 OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=new_entry AND context_id='10000000-0000-4000-8000-000000000001' AND value_paid=18.12)
 OR (SELECT current_balance FROM public.financial_accounts WHERE id=family)<>100 THEN RAISE EXCEPTION 'corporate import scope regression'; END IF;
 res:=public.fin_e3_import_statement_batch_v1(b,'mc-test.ofx','ofx',rows);
 IF res#>>'{rows,0,replayed}'<>'true' OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>bal+18.12 THEN RAISE EXCEPTION 'corporate replay regression'; END IF;
 BEGIN
  PERFORM public.fin_e3_import_statement_batch_v1(family,'mc-test.ofx','ofx',jsonb_build_array((rows->0)||jsonb_build_object('hash',fin_e3_card_private.statement_hash(family,d,18.12,'receber','Corporate independent fact','MC-CORP-1'))));
  RAISE EXCEPTION 'cross context unexpectedly accepted';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='cross context unexpectedly accepted' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.fin_e3_import_statement_batch_v1(b,'mc-test.ofx','ofx',jsonb_build_array(jsonb_build_object('mode','entry','entry_id','50000000-0000-4000-8000-000000000002','type','receber','value','18.12','movement_date',d,'description','Family target','external_id','MC-CROSS-1','hash',fin_e3_card_private.statement_hash(b,d,18.12,'receber','Family target','MC-CROSS-1'))));
  RAISE EXCEPTION 'cross context target unexpectedly accepted';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='cross context target unexpectedly accepted' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.fin_e3_statement_evidence_state_v1(family,ARRAY[h],d,d);
  RAISE EXCEPTION 'cross context evidence read accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=family)<>100 OR (SELECT value_paid FROM public.financial_entries WHERE id='50000000-0000-4000-8000-000000000002')<>0 THEN RAISE EXCEPTION 'family ledger modified'; END IF;
END $scope$;
\echo FIN-MC corporate G3 bank scope regression passed

\ir fin_mc_e01_card_scope_disposable.sql
