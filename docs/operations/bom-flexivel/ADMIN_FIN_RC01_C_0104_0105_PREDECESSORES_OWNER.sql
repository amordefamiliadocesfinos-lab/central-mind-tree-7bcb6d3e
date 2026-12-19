-- PACOTE OPE/FIN: PREDECESSORES 0104 E 0105 - USO MANUAL EXCLUSIVO DO PROPRIETARIO
-- APROVACAO: exigir ciencia do Especialista Financeiro antes da execucao.
-- Escopo: reaplicar exatamente os SQLs originais 0104/0105 em transacao unica e registrar no Drizzle.
-- Fonte: branch GitHub main; hashes calculados no PostgreSQL sobre bytes UTF-8 da fonte.
-- NAO USAR CONSTRUTOR LOVABLE. SQL Editor administrativo, papel postgres, um unico Run.
-- NAO EXECUTAR se outro migrador/publicacao estiver operando. Nunca executar duas vezes.
-- PRE-FLIGHT em 19/12: ledger termina na 0103; funcoes 0104 e 0105 existem e trigger 0105 ativo.
-- Motivo para reaplicar: nao registrar migracoes ausentes sem efetiva execucao dos seus SQLs.
-- A reversao de qualquer erro e automatica, pois todo o trabalho ocorre em um unico DO.
DO $administrativo_0104_0105$
DECLARE
  v_sql_104 text := $arquivo_original_104$-- FIN-RC01-C — migration 0104, owner-authorized D+21 managerial receivable.
-- Finance-only explicit admission of a new Shopee receivable; no automatic cash.
-- No changes to operational writer, bank movements, settlement or historical rows.
-- Manual documentary verification is a required FINANCE approval, not a Shopee push event.
CREATE OR REPLACE FUNCTION public.fin_rc01_c_admit_new_shopee_receivable_v1(
  p_order_id uuid,
  p_evidence jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_account public.channel_accounts%ROWTYPE;
  v_platform public.digital_platforms%ROWTYPE;
  v_existing public.financial_entries%ROWTYPE;
  v_id uuid;
  v_gross numeric;
  v_due_date date;
  v_context uuid := '10000000-0000-4000-8000-000000000001'::uuid;
BEGIN
  IF auth.role() <> 'authenticated'
    OR COALESCE(public.current_app_user_role(), '') <> 'Administrador'
    OR auth.uid() IS NULL
  THEN
    RAISE EXCEPTION 'fin_rc01_c_finance_approval_required';
  END IF;

  IF p_order_id IS NULL
    OR p_evidence IS NULL OR jsonb_typeof(p_evidence) <> 'object'
  THEN
    RAISE EXCEPTION 'fin_rc01_c_required_evidence_missing';
  END IF;

  -- An authorized Finance reviewer must attest a verifiable source and due date.
  -- Never treat Shopee pay_time, push status or shipping as bank-credit evidence.
  IF p_evidence->>'source' IS DISTINCT FROM 'shopee_order_detail_verified'
    OR p_evidence->>'commercial_obligation_confirmed' IS DISTINCT FROM 'true'
    OR p_evidence->>'finance_approved' IS DISTINCT FROM 'true'
    OR NULLIF(btrim(p_evidence->>'source_reference'), '') IS NULL
    OR NULLIF(btrim(p_evidence->>'verified_at'), '') IS NULL
    OR p_evidence->>'order_id' IS DISTINCT FROM p_order_id::text
  THEN
    RAISE EXCEPTION 'fin_rc01_c_commercial_evidence_not_approved';
  END IF;

  -- One order per transaction; UNIQUE index remains the ultimate concurrency guard.
  PERFORM pg_advisory_xact_lock(hashtextextended('fin_rc01_c:' || p_order_id::text, 0));
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'fin_rc01_c_order_not_found'; END IF;

  IF v_order.channel IS DISTINCT FROM 'shopee'
    OR v_order.sale_origin IS DISTINCT FROM 'shopee_open_platform'
    OR v_order.deleted_at IS NOT NULL
    OR v_order.channel_account_id IS NULL
    OR NULLIF(btrim(v_order.order_number), '') IS NULL
    OR v_order.status IN ('cancelado','cancelled','devolvido','refunded')
    OR v_order.payment_status IS DISTINCT FROM 'pendente'
    OR v_order.created_at < '2026-12-19 00:00:00+00'::timestamptz
  THEN
    RAISE EXCEPTION 'fin_rc01_c_order_not_eligible_or_historical';
  END IF;

  IF p_evidence->>'channel_account_id' IS DISTINCT FROM v_order.channel_account_id::text
    OR p_evidence->>'external_order_id' IS DISTINCT FROM v_order.order_number
  THEN
    RAISE EXCEPTION 'fin_rc01_c_order_evidence_identity_mismatch';
  END IF;

  SELECT * INTO v_account FROM public.channel_accounts
   WHERE id = v_order.channel_account_id AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'fin_rc01_c_seller_account_inactive'; END IF;
  SELECT * INTO v_platform FROM public.digital_platforms
   WHERE id = v_account.platform_id AND is_active = true
     AND group_type = 'marketplace' AND name ILIKE '%shopee%';
  IF NOT FOUND THEN RAISE EXCEPTION 'fin_rc01_c_marketplace_identity_invalid'; END IF;

  -- Owner-approved managerial forecast: first Core registration + 21 calendar days.
  -- This is NOT a Shopee contractual maximum or confirmed bank-credit date.
  IF v_order.created_at IS NULL THEN RAISE EXCEPTION 'fin_rc01_c_registration_date_missing'; END IF;
  v_due_date := (v_order.created_at AT TIME ZONE 'America/Sao_Paulo')::date + 21;
  v_gross := v_order.total_value;
  IF v_gross IS NULL OR v_gross <= 0 OR v_gross IS DISTINCT FROM round(v_gross, 2)
  THEN RAISE EXCEPTION 'fin_rc01_c_gross_amount_invalid'; END IF;

  -- Explicit review if ANY receivable exists, including cancelled FIN14.
  SELECT * INTO v_existing FROM public.financial_entries
   WHERE order_id = p_order_id AND type = 'receber' AND parent_entry_id IS NULL
   LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('status',
      CASE WHEN v_existing.lifecycle_status = 'cancelled' THEN 'blocked_existing_cancelled' ELSE 'already_registered' END,
      'order_id',p_order_id,
      'financial_entry_id',v_existing.id,'lifecycle_status',v_existing.lifecycle_status);
  END IF;

  INSERT INTO public.financial_entries
    (type,description,value,value_paid,due_date,order_id,context_id,
     sales_channel,channel_account_id,platform_id,marketplace_account,
     lifecycle_status,notes,import_source)
  VALUES
    ('receber','Pedido Shopee ' || v_order.order_number || ' — recebível previsto',
     v_gross,0,v_due_date,p_order_id,v_context,
     'shopee',v_account.id,v_platform.id,v_account.name,
     'active',
     'FIN-RC01-C | Evidência financeira aprovada: ' ||
       left(p_evidence->>'source_reference',160) ||
       ' | Verificado: ' || left(p_evidence->>'verified_at',40),
     'fin_rc01_c_shopee_new_order')
  RETURNING id INTO v_id;

  -- No financial_movements, no value_paid, no settlement, no cash reconciliation.
  RETURN jsonb_build_object('status','created','order_id',p_order_id,
    'financial_entry_id',v_id,'gross_value',v_gross,'forecast_due_date',v_due_date,'forecast_days',21,'cash_movement_created',false);
END;
$function$;

REVOKE ALL ON FUNCTION public.fin_rc01_c_admit_new_shopee_receivable_v1(uuid,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fin_rc01_c_admit_new_shopee_receivable_v1(uuid,jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.fin_rc01_c_admit_new_shopee_receivable_v1(uuid,jsonb) TO authenticated;
$arquivo_original_104$;
  v_sql_105 text := $arquivo_original_105$-- FIN-RC01-C / 0105 — Automatic, simple Shopee receivable admission.
-- Owner decision: order + canonical shop + valid amount, no commercial attestation engine.
-- Future orders only; no historical backfill, no cash, no settlement, no D11/Hub change.
-- Keep the original 0104 function for audit compatibility but remove browser execution:
REVOKE ALL ON FUNCTION public.fin_rc01_c_admit_new_shopee_receivable_v1(uuid,jsonb) FROM authenticated;
REVOKE ALL ON FUNCTION public.fin_rc01_c_admit_new_shopee_receivable_v1(uuid,jsonb) FROM anon;
REVOKE ALL ON FUNCTION public.fin_rc01_c_admit_new_shopee_receivable_v1(uuid,jsonb) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.fin_rc01_c_auto_new_shopee_receivable_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_account public.channel_accounts%ROWTYPE;
  v_platform public.digital_platforms%ROWTYPE;
  v_due_date date;
BEGIN
  -- No updates, backfills or automatic admission for legacy/historical orders.
  IF TG_OP <> 'INSERT'
    OR NEW.channel IS DISTINCT FROM 'shopee'
    OR NEW.sale_origin IS DISTINCT FROM 'shopee_open_platform'
    OR NEW.deleted_at IS NOT NULL
    OR NEW.channel_account_id IS NULL
    OR NULLIF(btrim(NEW.order_number), '') IS NULL
    OR NEW.status IN ('cancelado','cancelled','devolvido','refunded')
    OR NEW.payment_status IS DISTINCT FROM 'pendente'
    OR NEW.created_at IS NULL
    OR NEW.created_at < '2026-12-19 00:00:00+00'::timestamptz
    OR NEW.total_value IS NULL
    OR NEW.total_value <= 0
    OR NEW.total_value IS DISTINCT FROM round(NEW.total_value,2)
  THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_account FROM public.channel_accounts
    WHERE id = NEW.channel_account_id AND is_active = true;
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT * INTO v_platform FROM public.digital_platforms
    WHERE id = v_account.platform_id
      AND is_active = true
      AND group_type = 'marketplace'
      AND name ILIKE '%shopee%';
  IF NOT FOUND THEN RETURN NEW; END IF;

  -- D+21 calendar days from first Core registration, Sao Paulo local date.
  v_due_date := (NEW.created_at AT TIME ZONE 'America/Sao_Paulo')::date + 21;

  -- The unique partial index also covers cancelled FIN14 receivables.
  -- Never overwrite, reopen or create a second receivable for an order.
  INSERT INTO public.financial_entries (
    type, description, value, value_paid, due_date, order_id, context_id,
    sales_channel, channel_account_id, platform_id, marketplace_account,
    lifecycle_status, notes, import_source
  )
  VALUES (
    'receber',
    'Pedido Shopee ' || NEW.order_number || ' — recebível previsto',
    NEW.total_value, 0, v_due_date, NEW.id,
    '10000000-0000-4000-8000-000000000001'::uuid,
    'shopee', v_account.id, v_platform.id, v_account.name,
    'active',
    'FIN-RC01-C | Registro automático | Previsão gerencial D+21; não é repasse confirmado',
    'fin_rc01_c_shopee_new_order'
  )
  ON CONFLICT (order_id)
    WHERE order_id IS NOT NULL AND type = 'receber' AND parent_entry_id IS NULL
    DO NOTHING;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.fin_rc01_c_auto_new_shopee_receivable_v1() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fin_rc01_c_auto_new_shopee_receivable_v1() FROM anon;
REVOKE ALL ON FUNCTION public.fin_rc01_c_auto_new_shopee_receivable_v1() FROM authenticated;

DROP TRIGGER IF EXISTS trg_fin_rc01_c_new_shopee_receivable ON public.orders;
CREATE TRIGGER trg_fin_rc01_c_new_shopee_receivable
AFTER INSERT ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.fin_rc01_c_auto_new_shopee_receivable_v1();
$arquivo_original_105$;
  v_ledger_when bigint;
  v_ledger_hash text;
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'BLOQUEADO: executar somente como postgres no SQL Editor administrativo';
  END IF;
  IF to_regclass('drizzle.__drizzle_migrations') IS NULL THEN
    RAISE EXCEPTION 'BLOQUEADO: ledger Drizzle inexistente';
  END IF;
  LOCK TABLE drizzle.__drizzle_migrations IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  SELECT created_at, hash INTO v_ledger_when, v_ledger_hash
    FROM drizzle.__drizzle_migrations ORDER BY created_at DESC, id DESC LIMIT 1;
  IF v_ledger_when IS DISTINCT FROM 1797633443754::bigint
     OR v_ledger_hash IS DISTINCT FROM '5fc1dbd6184ccab8f645fb98cdd4fcb407071d06447e82f0270bf5c042f13077' THEN
    RAISE EXCEPTION 'BLOQUEADO: predecessor 0103 nao e mais o ultimo registro esperado (when %, hash %)',v_ledger_when,v_ledger_hash;
  END IF;
  IF (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at=1797633443754::bigint) <> 1
     OR EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at IN (1797681600000::bigint,1797681600001::bigint)) THEN
    RAISE EXCEPTION 'BLOQUEADO: ledger duplicado ou 0104/0105 ja registradas; reavaliar antes de repetir';
  END IF;
  IF to_regprocedure('public.fin_rc01_c_admit_new_shopee_receivable_v1(uuid,jsonb)') IS NULL
    OR to_regprocedure('public.fin_rc01_c_auto_new_shopee_receivable_v1()') IS NULL
    OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='trg_fin_rc01_c_new_shopee_receivable' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'BLOQUEADO: estrutura FIN 0104/0105 nao corresponde ao pre-flight; rever com Financeiro';
  END IF;
  IF encode(sha256(convert_to(v_sql_104, 'UTF8')), 'hex') <> '5a99b08454db254ddf1b98846695dee32fd304516c85972f27b6f1a1e428181f' THEN
    RAISE EXCEPTION 'BLOQUEADO: SHA-256 da migration 0104 diferente do arquivo GitHub main';
  END IF;
  IF encode(sha256(convert_to(v_sql_105, 'UTF8')), 'hex') <> 'd625067960817cdca62b8a3e33b3bc73181e60f1521bd729972f4f6127bf6f42' THEN
    RAISE EXCEPTION 'BLOQUEADO: SHA-256 da migration 0105 diferente do arquivo GitHub main';
  END IF;

  -- Reaplicacao do SQL 0104 byte-a-byte em sequencia de sentencas.
  EXECUTE substring(v_sql_104 FROM 1 FOR 5497); -- original 0104: instrucao 1
  EXECUTE substring(v_sql_104 FROM 5498 FOR 98); -- original 0104: instrucao 2
  EXECUTE substring(v_sql_104 FROM 5596 FOR 95); -- original 0104: instrucao 3
  EXECUTE substring(v_sql_104 FROM 5691 FOR 105); -- original 0104: instrucao 4
  INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES ('5a99b08454db254ddf1b98846695dee32fd304516c85972f27b6f1a1e428181f',1797681600000::bigint);
  -- Reaplicacao do SQL 0105 restabelece o estado definitivo de permissoes e trigger.
  EXECUTE substring(v_sql_105 FROM 1 FOR 444); -- original 0105: instrucao 1
  EXECUTE substring(v_sql_105 FROM 445 FOR 95); -- original 0105: instrucao 2
  EXECUTE substring(v_sql_105 FROM 540 FOR 97); -- original 0105: instrucao 3
  EXECUTE substring(v_sql_105 FROM 637 FOR 2475); -- original 0105: instrucao 4
  EXECUTE substring(v_sql_105 FROM 3112 FOR 87); -- original 0105: instrucao 5
  EXECUTE substring(v_sql_105 FROM 3199 FOR 84); -- original 0105: instrucao 6
  EXECUTE substring(v_sql_105 FROM 3283 FOR 93); -- original 0105: instrucao 7
  EXECUTE substring(v_sql_105 FROM 3376 FOR 79); -- original 0105: instrucao 8
  EXECUTE substring(v_sql_105 FROM 3455 FOR 163); -- original 0105: instrucao 9
  IF to_regprocedure('public.fin_rc01_c_auto_new_shopee_receivable_v1()') IS NULL
    OR (SELECT count(*) FROM pg_trigger WHERE tgname='trg_fin_rc01_c_new_shopee_receivable' AND NOT tgisinternal) <> 1
    OR has_function_privilege('authenticated','public.fin_rc01_c_admit_new_shopee_receivable_v1(uuid,jsonb)','EXECUTE')
    OR has_function_privilege('anon','public.fin_rc01_c_auto_new_shopee_receivable_v1()','EXECUTE') THEN
    RAISE EXCEPTION 'BLOQUEADO: invariantes financeiras finais nao aprovadas';
  END IF;
  INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES ('d625067960817cdca62b8a3e33b3bc73181e60f1521bd729972f4f6127bf6f42',1797681600001::bigint);
  IF (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at IN (1797681600000::bigint,1797681600001::bigint)) <> 2 THEN
    RAISE EXCEPTION 'BLOQUEADO: registro 0104/0105 incompleto';
  END IF;
  RAISE NOTICE '0104 e 0105 aplicadas e registradas atomicamente. Conferir ledger apos o Run.';
END;
$administrativo_0104_0105$;
