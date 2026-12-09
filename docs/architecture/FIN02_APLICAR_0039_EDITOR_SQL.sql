-- FIN-02 | APLICACAO ADMINISTRATIVA NO EDITOR SQL OFICIAL
-- Fonte imutavel: PR #1575, merge 1b3271e25235db1f186134fa1a5518f971173e7b, blob 70106325161e985b86635cbf1f4659fe81e102ad.
-- Uma unica transacao. Nao executar em paralelo com outro migrador.
DO $deploy_fin02$
DECLARE
  payload constant text := $migration_fin02$-- FIN-02: ciclo compra/cartão. Base: definições efetivamente implantadas no Core em 09/12/2026.
-- Preserve ACLs, auth contracts, financial entry IDs, amounts and movements.
-- No new tables, permissions, financial engines, or cash movements.
CREATE OR REPLACE FUNCTION public.register_purchase_billing(p_purchase_order_id uuid, p_installments jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_purchase public.purchase_orders%ROWTYPE;
  v_supplier_name text;
  v_total numeric(20,2);
  v_installments_total numeric(20,2);
  v_installment_count integer;
  v_distinct_installment_count integer;
  v_min_installment integer;
  v_max_installment integer;
  v_existing_count integer;
  v_entry_ids jsonb;
  v_installment jsonb;
  v_entry public.financial_entries%ROWTYPE;
  v_entry_id uuid;
  v_card uuid;
  v_due date;
  v_amount numeric;
  v_number integer;
BEGIN
  IF auth.role() <> 'service_role'
     AND COALESCE(public.current_app_user_role(), '') NOT IN ('Administrador','VENDA','LIDER PRODUÇÃO') THEN
    RAISE EXCEPTION 'operations_order_write_required';
  END IF;

  IF p_installments IS NULL
     OR jsonb_typeof(p_installments) <> 'array'
     OR jsonb_array_length(p_installments) = 0 THEN
    RAISE EXCEPTION 'Informe ao menos uma parcela financeira.';
  END IF;

  SELECT * INTO v_purchase
  FROM public.purchase_orders
  WHERE id = p_purchase_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido de compra não encontrado.';
  END IF;

  IF v_purchase.status IN ('rascunho','cancelado') THEN
    RAISE EXCEPTION 'O pedido precisa estar confirmado e não cancelado antes do faturamento.';
  END IF;

  IF v_purchase.billing_status = 'invoiced' THEN
    SELECT coalesce(jsonb_agg(id ORDER BY purchase_installment_number), '[]'::jsonb)
    INTO v_entry_ids
    FROM public.financial_entries
    WHERE purchase_order_id = p_purchase_order_id
      AND type = 'pagar';

    RETURN jsonb_build_object(
      'purchase_order_id', p_purchase_order_id,
      'billing_status', 'invoiced',
      'already_invoiced', true,
      'billed_at', v_purchase.billed_at,
      'financial_entry_ids', v_entry_ids
    );
  END IF;

  -- Serialize with the existing card importer before examining obligations.
  LOCK TABLE public.financial_entries IN SHARE ROW EXCLUSIVE MODE;

  SELECT count(*) INTO v_existing_count
  FROM public.financial_entries
  WHERE purchase_order_id = p_purchase_order_id;

  IF v_existing_count > 0 THEN
    RAISE EXCEPTION 'Esta compra já possui obrigações financeiras vinculadas e exige regularização explícita.';
  END IF;

  SELECT round(
    coalesce(sum(ordered_purchase_qty * unit_price),0)
      + coalesce(v_purchase.freight_amount,0),
    2
  )
  INTO v_total
  FROM public.purchase_order_items
  WHERE purchase_order_id = p_purchase_order_id;

  IF EXISTS (SELECT 1 FROM public.purchase_final_closures WHERE purchase_order_id=p_purchase_order_id) THEN
    SELECT effective_amount INTO v_total FROM public.purchase_final_closures WHERE purchase_order_id=p_purchase_order_id;
  END IF;

  IF v_total <= 0 THEN
    RAISE EXCEPTION 'O total comercial da compra deve ser maior que zero.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_installments) AS installment
    WHERE (installment->>'installment_number') IS NULL
       OR (installment->>'value') IS NULL
       OR (installment->>'due_date') IS NULL
       OR (installment->>'installment_number') !~ '^[0-9]+$'
       OR (installment->>'value') !~ '^[0-9]+([.][0-9]{1,2})?$'
       OR (installment->>'due_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       OR (installment->>'installment_number')::integer <= 0
       OR (installment->>'value')::numeric <= 0
  ) THEN
    RAISE EXCEPTION 'Parcelas inválidas. Informe número, valor positivo e vencimento válido.';
  END IF;

  PERFORM (installment->>'due_date')::date
  FROM jsonb_array_elements(p_installments) AS installment;

  SELECT
    count(*)::integer,
    count(DISTINCT (installment->>'installment_number')::integer)::integer,
    min((installment->>'installment_number')::integer),
    max((installment->>'installment_number')::integer),
    round(sum((installment->>'value')::numeric),2)
  INTO
    v_installment_count,
    v_distinct_installment_count,
    v_min_installment,
    v_max_installment,
    v_installments_total
  FROM jsonb_array_elements(p_installments) AS installment;

  IF v_distinct_installment_count <> v_installment_count
     OR v_min_installment <> 1
     OR v_max_installment <> v_installment_count THEN
    RAISE EXCEPTION 'As parcelas devem ser numeradas sequencialmente a partir de 1, sem duplicidade.';
  END IF;

  IF v_installments_total <> v_total THEN
    RAISE EXCEPTION 'A soma das parcelas (%) deve ser igual ao total comercial da compra (%).',
      v_installments_total, v_total;
  END IF;

  -- Explicit card selection is a contract, not an optional UI hint.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_installments) i
    WHERE (i ? 'payment_method' OR i ? 'account_id' OR i ? 'existing_entry_id' OR i ? 'distinct_card_purchase')
      AND (
        coalesce(i->>'payment_method','') <> 'cartao'
        OR coalesce(i->>'account_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      )
  ) THEN RAISE EXCEPTION 'Informe um cartão financeiro válido.'; END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_installments) i
    WHERE i->>'payment_method'='cartao' AND NOT EXISTS (
      SELECT 1 FROM public.financial_accounts a WHERE a.id=(i->>'account_id')::uuid AND a.type='cartao' AND a.is_active
    )
  ) THEN RAISE EXCEPTION 'Cartão financeiro inválido ou inativo.'; END IF;
  IF EXISTS (
    SELECT i->>'existing_entry_id' FROM jsonb_array_elements(p_installments) i
    WHERE nullif(i->>'existing_entry_id','') IS NOT NULL
    GROUP BY 1 HAVING count(*)>1
  ) THEN RAISE EXCEPTION 'A mesma obrigação não pode representar duas parcelas.'; END IF;

  SELECT name INTO v_supplier_name
  FROM public.contacts
  WHERE id = v_purchase.supplier_contact_id;

  v_entry_ids := '[]'::jsonb;
  FOR v_installment IN SELECT i FROM jsonb_array_elements(p_installments) i ORDER BY (i->>'installment_number')::integer LOOP
    v_number := (v_installment->>'installment_number')::integer;
    v_amount := (v_installment->>'value')::numeric;
    v_due := (v_installment->>'due_date')::date;
    v_card := nullif(v_installment->>'account_id','')::uuid;
    v_entry_id := nullif(v_installment->>'existing_entry_id','')::uuid;

    IF v_entry_id IS NOT NULL THEN
      SELECT * INTO v_entry FROM public.financial_entries WHERE id=v_entry_id FOR UPDATE;
      IF v_entry.id IS NULL OR v_entry.type<>'pagar' OR v_entry.lifecycle_status<>'active'
        OR v_entry.account_id IS DISTINCT FROM v_card OR v_entry.value<>v_amount
        OR v_entry.purchase_order_id IS NOT NULL OR v_entry.order_id IS NOT NULL
        OR v_entry.import_source IS DISTINCT FROM 'extrato_cartao' OR v_entry.import_hash IS NULL
        OR abs(v_entry.due_date-v_due)>45
        OR coalesce(v_entry.import_transaction_date,v_entry.due_date)>v_due
        OR (v_entry.due_date<>v_due AND (coalesce(v_entry.value_paid,0)<>0 OR v_entry.payment_date IS NOT NULL OR v_entry.is_conciliated
          OR EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.entry_id=v_entry.id)))
      THEN RAISE EXCEPTION 'Parcela de cartão selecionada mudou ou não corresponde à compra.'; END IF;

      UPDATE public.financial_entries SET
        purchase_order_id=p_purchase_order_id,
        purchase_installment_number=v_number,
        payment_method='cartao',
        contact_id=coalesce(contact_id,v_purchase.supplier_contact_id),
        original_due_date=coalesce(original_due_date,due_date),
        due_date=v_due,
        notes=concat_ws(E'\n',notes,format('FIN-02: parcela OFX existente vinculada à compra %s (%s/%s). Preservado identificador, valor e pagamentos.',v_purchase.internal_purchase_number,v_number,v_installment_count)),
        updated_at=now()
      WHERE id=v_entry_id;
    ELSE
      IF v_card IS NOT NULL AND NOT coalesce((v_installment->>'distinct_card_purchase')::boolean,false)
        AND EXISTS(SELECT 1 FROM public.financial_entries e
          WHERE e.type='pagar' AND e.lifecycle_status='active' AND e.account_id=v_card
          AND e.purchase_order_id IS NULL AND e.order_id IS NULL
          AND e.import_source='extrato_cartao' AND e.import_hash IS NOT NULL AND e.value=v_amount
          AND abs(e.due_date-v_due)<=45 AND coalesce(e.import_transaction_date,e.due_date)<=v_due)
      THEN RAISE EXCEPTION 'Já existe possível parcela no cartão. Vincule o lançamento ou confirme uma compra distinta.'; END IF;

      INSERT INTO public.financial_entries(type,description,value,due_date,contact_id,document_number,notes,purchase_order_id,purchase_installment_number,payment_method,account_id)
      VALUES('pagar',format('Compra %s — %s · Parcela %s/%s',coalesce(v_purchase.internal_purchase_number,left(v_purchase.id::text,8)),coalesce(v_supplier_name,'Fornecedor'),v_number,v_installment_count),
        v_amount,v_due,v_purchase.supplier_contact_id,v_purchase.internal_purchase_number,
        'Gerado automaticamente no faturamento da compra. Não representa pagamento.' ||
          CASE WHEN coalesce((v_installment->>'distinct_card_purchase')::boolean,false) THEN ' FIN-02: operador confirmou parcela distinta dos registros OFX apresentados.' ELSE '' END,
        p_purchase_order_id,v_number,CASE WHEN v_card IS NOT NULL THEN 'cartao' END,v_card)
      RETURNING id INTO v_entry_id;
    END IF;
    v_entry_ids:=v_entry_ids||jsonb_build_array(v_entry_id);
  END LOOP;

  PERFORM set_config('app.purchase_billing_authorized', '1', true);

  UPDATE public.purchase_orders
  SET billing_status = 'invoiced',
      billed_at = coalesce(billed_at, now()),
      updated_at = now()
  WHERE id = p_purchase_order_id
  RETURNING * INTO v_purchase;

  RETURN jsonb_build_object(
    'purchase_order_id', p_purchase_order_id,
    'billing_status', v_purchase.billing_status,
    'already_invoiced', false,
    'billed_at', v_purchase.billed_at,
    'commercial_total', v_total,
    'financial_entry_ids', v_entry_ids
  );
END;
$function$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.import_purchases(p_account uuid, p_file_name text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE r record; a public.financial_accounts%ROWTYPE; e public.financial_entries%ROWTYPE;
 owner_cap uuid; approval fin_e3_card_private.authorizations%ROWTYPE; output jsonb:='[]'; n integer; m_before bigint;
 new_count integer:=0; before_entries bigint; item_id uuid; replay boolean;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'card administrator required'; END IF;
 owner_cap:=fin_e3_card_private.lock_owner_capability();
 IF owner_cap IS NULL THEN
  SELECT * INTO approval FROM fin_e3_card_private.authorizations WHERE actor_id=auth.uid() AND account_id=p_account AND enabled AND expires_at>clock_timestamp() FOR SHARE;
  IF approval.actor_id IS NULL THEN RAISE EXCEPTION 'protected card authorization required'; END IF;
 END IF;
 IF p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' THEN RAISE EXCEPTION 'invalid card batch'; END IF;
 n:=jsonb_array_length(p_rows);
 IF n NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'invalid card batch size'; END IF;
 IF p_file_name IS NULL OR length(p_file_name)>255 OR right(lower(p_file_name),4)<>'.ofx' THEN RAISE EXCEPTION 'OFX filename required'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_rows) x(type text,mode text,hash text,description text,external_id text,movement_date date,value numeric,category_id uuid,order_id uuid,entry_id uuid,movement_id uuid,contact_id uuid)
 WHERE type IS DISTINCT FROM 'pagar' OR mode IS DISTINCT FROM 'new' OR nullif(btrim(external_id),'') IS NULL OR length(external_id)>512 OR description IS NULL OR length(description)>1000 OR category_id IS NULL OR order_id IS NOT NULL OR entry_id IS NOT NULL OR movement_id IS NOT NULL OR contact_id IS NOT NULL
 OR hash IS DISTINCT FROM fin_e3_card_private.statement_hash(p_account,movement_date,value,'pagar',description,external_id)) THEN RAISE EXCEPTION 'invalid card purchase identity'; END IF;
 IF (SELECT count(DISTINCT hash) FROM jsonb_to_recordset(p_rows) x(hash text))<>n THEN RAISE EXCEPTION 'duplicate card hash'; END IF;
 -- Protect the precheck from concurrent legacy writes. Do not wait; laboratory
 -- evidence does not prove the production latency or prevent later legacy writes.
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 SELECT * INTO a FROM public.financial_accounts WHERE id=p_account;
 IF a.id IS NULL OR NOT a.is_active OR a.type<>'cartao' THEN RAISE EXCEPTION 'invalid card account'; END IF;
 SELECT count(*) INTO m_before FROM public.financial_movements;
 SELECT count(*) INTO before_entries FROM public.financial_entries;
 -- Validate every selected fact against the PREEXISTING ledger before inserting.
 -- Distinct valid FITIDs on same day/amount within a single OFX are not duplicates.
 -- Existing similar facts with different hashes are ambiguous across formats.
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(hash text,description text,external_id text,movement_date date,value numeric,category_id uuid) ORDER BY hash LOOP
  IF NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos')) THEN RAISE EXCEPTION 'invalid card category'; END IF;
  SELECT * INTO e FROM public.financial_entries WHERE import_hash=r.hash;
  IF e.id IS NOT NULL THEN
   IF e.account_id IS DISTINCT FROM p_account OR e.type<>'pagar' OR e.value<>r.value OR coalesce(e.import_transaction_date,e.due_date)<>r.movement_date OR e.lifecycle_status<>'active' OR e.import_source IS DISTINCT FROM 'extrato_cartao' THEN RAISE EXCEPTION 'card hash conflict'; END IF;
  ELSIF EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.account_id IS NOT DISTINCT FROM p_account AND z.type='pagar' AND z.lifecycle_status='active' AND z.value=r.value AND (coalesce(z.import_transaction_date,z.due_date) BETWEEN r.movement_date-7 AND r.movement_date+7
   OR (z.import_hash IS NULL AND z.import_source IS NULL AND z.value_paid=0 AND z.payment_date IS NULL AND lower(btrim(z.description))=lower(btrim(r.description)))))
   OR EXISTS(SELECT 1 FROM public.financial_entries z
    WHERE (z.account_id IS NULL OR z.account_id=p_account) AND z.purchase_order_id IS NOT NULL
      AND z.type='pagar' AND z.lifecycle_status='active' AND z.value=r.value
      AND z.import_hash IS NULL AND z.import_source IS NULL AND z.value_paid=0 AND z.payment_date IS NULL)
  THEN RAISE EXCEPTION 'possible existing card purchase requires review'; END IF;
 END LOOP;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(hash text,description text,external_id text,movement_date date,value numeric,category_id uuid) ORDER BY hash LOOP
  SELECT id INTO item_id FROM public.financial_entries WHERE import_hash=r.hash;
  replay:=item_id IS NOT NULL;
  IF NOT replay THEN
   INSERT INTO public.financial_entries(type,description,value,value_paid,due_date,original_due_date,account_id,category_id,notes,import_source,import_file_name,import_file_type,imported_at,imported_by,import_hash,import_external_id,import_transaction_date,competence_date)
   VALUES('pagar',r.description,r.value,0,r.movement_date,r.movement_date,p_account,r.category_id,'Compra no cartão — importada via extrato','extrato_cartao',p_file_name,'ofx',now(),auth.uid()::text,r.hash,r.hash,r.movement_date,r.movement_date)
   RETURNING id INTO item_id;
   IF NOT EXISTS(SELECT 1 FROM public.financial_entries z WHERE z.id=item_id AND z.value=r.value AND z.value_paid=0 AND z.payment_date IS NULL AND NOT z.is_conciliated AND z.account_id=p_account AND z.category_id=r.category_id AND z.import_hash=r.hash) THEN RAISE EXCEPTION 'card purchase readback mismatch'; END IF;
   new_count:=new_count+1;
  END IF;
  output:=output||jsonb_build_array(jsonb_build_object('hash',r.hash,'entry_id',item_id,'replayed',replay,'movement_id',NULL));
 END LOOP;
 IF (SELECT count(*) FROM public.financial_entries)<>before_entries+new_count OR (SELECT count(*) FROM public.financial_movements)<>m_before OR (SELECT current_balance FROM public.financial_accounts WHERE id=p_account) IS DISTINCT FROM a.current_balance THEN RAISE EXCEPTION 'card batch changed cash or unexpected facts'; END IF;
 RETURN jsonb_build_object('contract','fin-e3-card-v1','count',n,'new_count',new_count,'rows',output);
END $function$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.owner_residual_snapshot(p_account uuid, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.id),'[]'::jsonb)
 FROM public.financial_entries e
 WHERE EXISTS(SELECT 1 FROM jsonb_to_recordset(p_payload) x(hash text,source_date date,due_date date,amount numeric,entry_id uuid)
 WHERE e.id=x.entry_id OR e.import_hash=x.hash OR
 (e.lifecycle_status='active' AND e.type='pagar' AND (e.account_id=p_account OR e.account_id IS NULL)
 AND e.value=x.amount AND (coalesce(e.import_transaction_date,e.due_date) BETWEEN x.source_date-7 AND x.source_date+7 OR e.due_date=x.due_date OR (e.purchase_order_id IS NOT NULL AND abs(e.due_date-x.due_date)<=45))));
$function$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.prepare_owner_residual(p_id uuid, p_account uuid, p_file_name text, p_file_digest text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE cap uuid; prior fin_e3_card_private.reviewed_residuals%ROWTYPE; snap jsonb; r record; e public.financial_entries%ROWTYPE; sess uuid;
BEGIN
 cap:=fin_e3_card_private.lock_owner_capability();
 IF cap IS NULL THEN RAISE EXCEPTION 'owner financial authority required'; END IF;
 sess:=(auth.jwt()->>'session_id')::uuid;
 IF p_id IS NULL OR p_account IS NULL OR p_file_name IS NULL OR length(p_file_name)>255 OR right(lower(p_file_name),4)<>'.ofx'
 OR p_file_digest IS NULL OR p_file_digest !~ '^[0-9a-f]{64}$' OR jsonb_typeof(p_payload) IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'invalid reviewed residual request'; END IF;
 IF jsonb_array_length(p_payload) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid residual batch size'; END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=p_account AND type='cartao' AND is_active) THEN RAISE EXCEPTION 'invalid card account'; END IF;
 SELECT * INTO prior FROM fin_e3_card_private.reviewed_residuals WHERE id=p_id FOR UPDATE;
 IF prior.id IS NOT NULL THEN
  IF prior.owner_capability_id IS DISTINCT FROM cap OR prior.actor_id IS DISTINCT FROM auth.uid() OR prior.session_id IS DISTINCT FROM sess OR prior.account_id IS DISTINCT FROM p_account
   OR prior.file_digest IS DISTINCT FROM p_file_digest OR prior.file_name IS DISTINCT FROM p_file_name OR prior.payload IS DISTINCT FROM p_payload
  THEN RAISE EXCEPTION 'reviewed residual request conflict'; END IF;
  RETURN jsonb_build_object('id',p_id,'replayed',true);
 END IF;
 IF (SELECT count(DISTINCT hash) FROM jsonb_to_recordset(p_payload) x(hash text))<>jsonb_array_length(p_payload)
 OR EXISTS(SELECT entry_id FROM jsonb_to_recordset(p_payload) x(entry_id uuid) WHERE entry_id IS NOT NULL GROUP BY entry_id HAVING count(*)>1)
 THEN RAISE EXCEPTION 'duplicate reviewed residual identity'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_payload) x(mode text,source_date date,amount numeric,description text,external_id text,hash text,category_id uuid,entry_id uuid,due_date date) LOOP
  IF r.mode IS NULL OR r.mode NOT IN('new','link','date') OR nullif(btrim(r.external_id),'') IS NULL OR length(r.external_id)>512
  OR r.description IS NULL OR length(r.description)>1000 OR r.hash IS NULL OR r.hash IS DISTINCT FROM fin_e3_card_private.statement_hash(p_account,r.source_date,r.amount,'pagar',r.description,r.external_id)
  OR (r.due_date IS NOT NULL AND r.due_date<r.source_date) OR (r.mode IN('new','date') AND r.due_date IS NULL)
  OR NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos'))
  THEN RAISE EXCEPTION 'invalid reviewed residual identity'; END IF;
  IF r.mode='new' THEN
   IF r.entry_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=r.hash) THEN RAISE EXCEPTION 'existing reviewed identity'; END IF;
  ELSE
   SELECT * INTO e FROM public.financial_entries WHERE id=r.entry_id;
   IF e.id IS NULL OR e.lifecycle_status<>'active' OR e.type<>'pagar' OR e.value<>r.amount OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated
   OR EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=e.id) THEN RAISE EXCEPTION 'reviewed target changed or settled'; END IF;
   IF r.mode='link' AND (e.order_id IS NOT NULL OR (e.account_id IS NOT NULL AND e.account_id<>p_account)
    OR (e.purchase_order_id IS NULL AND (
      e.account_id IS DISTINCT FROM p_account
      OR e.category_id IS DISTINCT FROM r.category_id
      OR r.due_date IS NULL OR e.due_date IS DISTINCT FROM r.due_date
      OR lower(btrim(e.description)) IS DISTINCT FROM lower(btrim(r.description))
      OR (SELECT count(*) FROM public.financial_entries m
          WHERE m.lifecycle_status='active' AND m.type='pagar' AND m.account_id=p_account
          AND m.purchase_order_id IS NULL AND m.order_id IS NULL
          AND m.import_hash IS NULL AND m.import_source IS NULL
          AND m.value=r.amount AND m.due_date=r.due_date AND m.category_id=r.category_id
          AND lower(btrim(m.description))=lower(btrim(r.description))
          AND m.value_paid=0 AND m.payment_date IS NULL AND NOT m.is_conciliated
          AND NOT EXISTS(SELECT 1 FROM public.financial_movements fm WHERE fm.entry_id=m.id))<>1))
    OR e.import_hash IS NOT NULL OR e.import_source IS NOT NULL OR (e.category_id IS NOT NULL AND e.category_id<>r.category_id)
    OR (r.due_date IS NOT NULL AND r.due_date<>e.due_date AND (e.purchase_order_id IS NULL OR abs(e.due_date-r.due_date)>45)) OR EXISTS(SELECT 1 FROM public.financial_entries WHERE import_hash=r.hash))
   THEN RAISE EXCEPTION 'reviewed purchase link mismatch'; END IF;
   IF r.mode='date' AND (e.purchase_order_id IS NOT NULL OR e.account_id IS DISTINCT FROM p_account OR e.import_hash IS DISTINCT FROM r.hash OR e.import_source IS DISTINCT FROM 'extrato_cartao'
    OR coalesce(e.import_transaction_date,e.due_date)<>r.source_date OR e.category_id IS DISTINCT FROM r.category_id)
   THEN RAISE EXCEPTION 'reviewed due date target mismatch'; END IF;
  END IF;
 END LOOP;

 snap:=fin_e3_card_private.owner_residual_snapshot(p_account,p_payload);
 INSERT INTO fin_e3_card_private.reviewed_residuals(id,authorization_request_id,actor_id,session_id,account_id,file_name,file_digest,payload,ledger_snapshot,decision_ref,approved_until,owner_capability_id)
 VALUES(p_id,NULL,auth.uid(),sess,p_account,p_file_name,p_file_digest,p_payload,snap,'owner exact review proposal; confirmation at apply',NULL,cap);
 RETURN jsonb_build_object('id',p_id,'replayed',false);
END $function$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION fin_e3_card_private.apply_reviewed_residual(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE q fin_e3_card_private.reviewed_residuals%ROWTYPE; r record; e public.financial_entries%ROWTYPE; out_rows jsonb:='[]'; b jsonb; before_count bigint; before_moves bigint; new_count int:=0; item_id uuid;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'card administrator required'; END IF;
 SELECT * INTO q FROM fin_e3_card_private.reviewed_residuals WHERE id=p_id AND actor_id=auth.uid() AND session_id::text=auth.jwt()->>'session_id' FOR UPDATE;
 IF q.id IS NULL THEN RAISE EXCEPTION 'protected residual approval required'; END IF;
 IF q.owner_capability_id IS NOT NULL THEN
  IF fin_e3_card_private.lock_owner_capability() IS DISTINCT FROM q.owner_capability_id THEN RAISE EXCEPTION 'owner financial authority required'; END IF;
 ELSE
  IF q.approved_until<=clock_timestamp() OR NOT EXISTS(SELECT 1 FROM fin_e3_card_private.authorizations g WHERE g.actor_id=q.actor_id AND g.account_id=q.account_id AND g.enabled AND g.expires_at=q.approved_until AND g.expires_at>clock_timestamp())
  THEN RAISE EXCEPTION 'protected residual approval required'; END IF;
 END IF;
 IF q.receipt IS NOT NULL THEN RETURN q.receipt||jsonb_build_object('replayed',true); END IF;
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=q.account_id AND type='cartao' AND is_active) THEN RAISE EXCEPTION 'invalid card account'; END IF;
 IF (CASE WHEN q.owner_capability_id IS NOT NULL THEN fin_e3_card_private.owner_residual_snapshot(q.account_id,q.payload) ELSE fin_e3_card_private.residual_snapshot(q.account_id,q.payload) END) IS DISTINCT FROM q.ledger_snapshot THEN RAISE EXCEPTION 'reviewed candidate snapshot changed'; END IF;
 SELECT count(*) INTO before_count FROM public.financial_entries;
 SELECT count(*) INTO before_moves FROM public.financial_movements;
 SELECT jsonb_object_agg(id,current_balance) INTO b FROM public.financial_accounts;
 FOR r IN SELECT * FROM jsonb_to_recordset(q.payload) x(mode text,source_date date,amount numeric,description text,external_id text,hash text,category_id uuid,entry_id uuid,due_date date) ORDER BY hash LOOP
  IF NOT EXISTS(SELECT 1 FROM public.financial_categories c WHERE c.id=r.category_id AND c.is_active AND c.type IN('pagar','ambos')) THEN RAISE EXCEPTION 'reviewed category changed'; END IF;
  IF r.mode='new' THEN
   INSERT INTO public.financial_entries(type,description,value,value_paid,due_date,original_due_date,account_id,category_id,notes,import_source,import_file_name,import_file_type,imported_at,imported_by,import_hash,import_external_id,import_transaction_date,competence_date)
   VALUES('pagar',r.description,r.amount,0,coalesce(r.due_date,r.source_date),coalesce(r.due_date,r.source_date),q.account_id,r.category_id,'Compra OFX — revisão explícita aprovada','extrato_cartao',q.file_name,'ofx',clock_timestamp(),auth.uid()::text,r.hash,r.hash,r.source_date,r.source_date) RETURNING id INTO item_id;
   new_count:=new_count+1;
  ELSE
   SELECT * INTO e FROM public.financial_entries WHERE id=r.entry_id FOR UPDATE;
   IF e.id IS NULL OR e.value_paid<>0 OR e.payment_date IS NOT NULL OR e.is_conciliated OR EXISTS(SELECT 1 FROM public.financial_movements WHERE entry_id=e.id) THEN RAISE EXCEPTION 'reviewed target changed or settled'; END IF;
   IF r.mode='link' THEN
    -- The explicit target is in the snapshot, but another identical manual
    -- obligation could have appeared outside the source-date window.
    IF e.purchase_order_id IS NULL AND (SELECT count(*) FROM public.financial_entries m
      WHERE m.lifecycle_status='active' AND m.type='pagar' AND m.account_id=q.account_id
      AND m.purchase_order_id IS NULL AND m.order_id IS NULL
      AND m.import_hash IS NULL AND m.import_source IS NULL
      AND m.value=r.amount AND m.due_date=r.due_date AND m.category_id=r.category_id
      AND lower(btrim(m.description))=lower(btrim(r.description))
      AND m.value_paid=0 AND m.payment_date IS NULL AND NOT m.is_conciliated
      AND NOT EXISTS(SELECT 1 FROM public.financial_movements fm WHERE fm.entry_id=m.id))<>1
    THEN RAISE EXCEPTION 'reviewed manual link no longer unique'; END IF;
    -- Owner-reviewed correction of a purchase invoice due date, without changing value or structural identity.
    IF e.purchase_order_id IS NOT NULL AND r.due_date IS NOT NULL AND e.due_date<>r.due_date THEN
      IF q.owner_capability_id IS NULL OR abs(e.due_date-r.due_date)>45 THEN RAISE EXCEPTION 'purchase due date correction requires owner review'; END IF;
      PERFORM set_config('app.purchase_regularization_authorized','1',true);
      UPDATE public.financial_entries SET original_due_date=coalesce(original_due_date,due_date),due_date=r.due_date,
        notes=concat_ws(E'\n',notes,format('FIN-02: vencimento da parcela corrigido de %s para %s pela fatura confirmada.',e.due_date,r.due_date)) WHERE id=e.id;
      PERFORM set_config('app.purchase_regularization_authorized','0',true);
    END IF;
    UPDATE public.financial_entries SET account_id=q.account_id,payment_method=CASE WHEN purchase_order_id IS NOT NULL THEN 'cartao' ELSE payment_method END,category_id=r.category_id,import_source='extrato_cartao',import_file_name=q.file_name,import_file_type='ofx',imported_at=clock_timestamp(),imported_by=auth.uid()::text,import_hash=r.hash,import_external_id=r.hash,import_transaction_date=r.source_date,updated_at=now() WHERE id=e.id;
   ELSE
    UPDATE public.financial_entries SET due_date=r.due_date,import_transaction_date=r.source_date,competence_date=coalesce(e.competence_date,r.source_date),updated_at=now() WHERE id=e.id;
   END IF;
   item_id:=e.id;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=item_id AND account_id=q.account_id AND import_hash=r.hash AND import_transaction_date=r.source_date AND value=r.amount AND value_paid=0 AND payment_date IS NULL AND NOT is_conciliated AND lifecycle_status='active' AND (r.due_date IS NULL OR due_date=r.due_date)) THEN RAISE EXCEPTION 'residual readback mismatch'; END IF;
  IF r.mode='link' AND NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=item_id AND purchase_order_id IS NOT DISTINCT FROM e.purchase_order_id AND order_id IS NOT DISTINCT FROM e.order_id AND description=e.description AND due_date=coalesce(r.due_date,e.due_date)) THEN RAISE EXCEPTION 'purchase link changed canonical obligation'; END IF;
  out_rows:=out_rows||jsonb_build_array(jsonb_build_object('hash',r.hash,'entry_id',item_id,'mode',r.mode));
 END LOOP;
 IF (SELECT count(*) FROM public.financial_entries)<>before_count+new_count OR (SELECT count(*) FROM public.financial_movements)<>before_moves OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM b THEN RAISE EXCEPTION 'reviewed residual changed cash or unexpected facts'; END IF;
 q.receipt:=jsonb_build_object('contract','fin-op02-reviewed-v1','id',q.id,'rows',out_rows,'new_count',new_count,'replayed',false);
 IF q.owner_capability_id IS NOT NULL THEN
  q.receipt:=q.receipt||jsonb_build_object('confirmed_by',auth.uid(),'authority_kind','owner_capability','authority_id',q.owner_capability_id);
 END IF;
 UPDATE fin_e3_card_private.reviewed_residuals SET applied_at=clock_timestamp(),receipt=q.receipt WHERE id=q.id;
 RETURN q.receipt;
END $function$;
$migration_fin02$;
  expected_hash constant text := '6a75170e04e9f7f8482a8919e75f12e6036e54a40c28fef420011ecbeaf3ab6f';
  previous_hash constant text := '5879eaad5c37fbeb23981a2aeb29b70c46823c8b892eb965a65e5a22ad1ef319';
  stmt text;
  prior_entries bigint;
  prior_movements bigint;
  prior_balances jsonb;
BEGIN
  IF encode(sha256(convert_to(payload,'UTF8')),'hex') <> expected_hash THEN
    RAISE EXCEPTION 'Arquivo 0039 alterado durante a copia. Nenhuma aplicacao.';
  END IF;
  LOCK TABLE drizzle.__drizzle_migrations IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  IF EXISTS(SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at=1796776561949 AND hash=expected_hash) THEN
    RAISE NOTICE '0039 ja registrada. Nenhuma repeticao.'; RETURN;
  END IF;
  IF (SELECT max(created_at) FROM drizzle.__drizzle_migrations) IS DISTINCT FROM 1796776561948::bigint
    OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at=1796776561948)<>1
    OR NOT EXISTS(SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at=1796776561948 AND hash=previous_hash)
    OR EXISTS(SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at=1796776561949 OR hash=expected_hash)
  THEN RAISE EXCEPTION 'Historico diferente de 0038. Confira antes de repetir.'; END IF;
  IF position('existing_entry_id' IN pg_get_functiondef('public.register_purchase_billing(uuid,jsonb)'::regprocedure))>0 THEN
    RAISE EXCEPTION 'Funcao ja alterada sem registro. Confira antes de repetir.';
  END IF;
  LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  SELECT count(*) INTO prior_entries FROM public.financial_entries;
  SELECT count(*) INTO prior_movements FROM public.financial_movements;
  SELECT jsonb_object_agg(id,current_balance) INTO prior_balances FROM public.financial_accounts;
  FOREACH stmt IN ARRAY string_to_array(payload,'--> statement-breakpoint') LOOP
    EXECUTE stmt;
  END LOOP;
  IF position('existing_entry_id' IN pg_get_functiondef('public.register_purchase_billing(uuid,jsonb)'::regprocedure))=0
    OR position('payment_method,account_id' IN pg_get_functiondef('public.register_purchase_billing(uuid,jsonb)'::regprocedure))=0
    OR position('purchase due date correction requires owner review' IN pg_get_functiondef('fin_e3_card_private.apply_reviewed_residual(uuid)'::regprocedure))=0
    OR (SELECT count(*) FROM public.financial_entries)<>prior_entries
    OR (SELECT count(*) FROM public.financial_movements)<>prior_movements
    OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM prior_balances
  THEN RAISE EXCEPTION 'Contraprova falhou. Nenhuma aplicacao.'; END IF;
  INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES(expected_hash,1796776561949);
  RAISE NOTICE 'FIN-02: migration 0039 executada e registrada na mesma transacao. Saldos preservados.';
END;
$deploy_fin02$;
