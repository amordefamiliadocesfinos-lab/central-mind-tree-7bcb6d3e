-- Disposable test only. Use synthetic managed context already provisioned by E02.4.
\ir ../../drizzle/migrations/0088_fin_mc_composite_settlement.sql
SELECT set_config('fixture.jwt','{"role":"authenticated"}',true);
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE ctx uuid:='10000000-0000-4000-8000-000000000005'; bank uuid:='30000000-0000-4000-8000-000000000006';
 dest uuid:=gen_random_uuid(); card uuid:=gen_random_uuid(); cat uuid:=gen_random_uuid(); d date:=current_date-1;
 a jsonb; b jsonb; alloc jsonb; res jsonb; x jsonb; y jsonb; e1 uuid; e2 uuid; before_bank numeric; before_entries integer;
BEGIN
 PERFORM public.fin_mc_personal_create_account_v1(ctx,dest,'Destination fixture','banco',10,current_date-2,'Fixture');
 PERFORM public.fin_mc_personal_create_account_v1(ctx,card,'Card fixture','cartao',0,NULL,'Fixture');
 PERFORM public.fin_mc_personal_create_category_v1(ctx,cat,'Fixture purchases','pagar');
 a:=fin_mc_private.import_new_facts(ctx,card,'card','card.ofx','ofx',repeat('a',64),jsonb_build_array(jsonb_build_object('external_id','purchase-1','type','pagar','description','Purchase A','value','3.00','movement_date',d,'due_date',current_date+2,'category_id',cat),jsonb_build_object('external_id','purchase-2','type','pagar','description','Purchase B','value','4.00','movement_date',d,'due_date',current_date+2,'category_id',cat)),NULL);
 e1:=(a#>>'{rows,0,entry_id}')::uuid;e2:=(a#>>'{rows,1,entry_id}')::uuid;
 alloc:=jsonb_build_array(jsonb_build_object('entry_id',e1,'amount',3),jsonb_build_object('entry_id',e2,'amount',4));
 SELECT current_balance INTO before_bank FROM public.financial_accounts WHERE id=bank;
 SELECT count(*) INTO before_entries FROM public.financial_entries WHERE context_id=ctx;
 BEGIN
  PERFORM fin_mc_private.settle_card_invoice_candidate(ctx,bank,card,'bank.csv','csv',repeat('b',64),'pay-1','Pagamento de fatura',8,d,alloc);
  RAISE EXCEPTION 'invalid allocation accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 res:=fin_mc_private.settle_card_invoice_candidate(ctx,bank,card,'bank.csv','csv',repeat('b',64),'pay-1','Pagamento de fatura',7,d,alloc);
 IF (res->>'balance_after')::numeric<>before_bank-7 OR (SELECT count(*) FROM public.financial_entries WHERE context_id=ctx)<>before_entries OR (SELECT sum(value_paid) FROM public.financial_entries WHERE id IN(e1,e2))<>7 THEN RAISE EXCEPTION 'card payment mismatch'; END IF;
 res:=fin_mc_private.settle_card_invoice_candidate(ctx,bank,card,'bank.csv','csv',repeat('b',64),'pay-1','Pagamento de fatura',7,d,alloc);
 IF res->>'replayed'<>'true' OR (SELECT current_balance FROM public.financial_accounts WHERE id=bank)<>before_bank-7 THEN RAISE EXCEPTION 'card replay mismatch'; END IF;
 BEGIN
  PERFORM fin_mc_private.import_new_facts(ctx,bank,'bank','bank.csv','csv',repeat('b',64),jsonb_build_array(jsonb_build_object('external_id','pay-1','type','pagar','description','Pagamento de fatura','value','7.00','movement_date',d,'due_date',d)),NULL);
  RAISE EXCEPTION 'composite fact imported twice';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=bank)<>before_bank-7 THEN RAISE EXCEPTION 'duplicate rollback failed'; END IF;
 x:=jsonb_build_object('external_id','transfer-out','type','pagar','description','PIX enviado','value','2.50','movement_date',d,'due_date',d);
 y:=jsonb_build_object('external_id','transfer-in','type','receber','description','PIX recebido','value','2.50','movement_date',d,'due_date',d);
 res:=fin_mc_private.own_transfer_candidate(ctx,bank,dest,'out.csv','csv',repeat('c',64),'in.csv','csv',repeat('d',64),x,y);
 IF (res->>'from_balance')::numeric<>before_bank-9.50 OR (res->>'to_balance')::numeric<>12.50 THEN RAISE EXCEPTION 'transfer balances wrong'; END IF;
 res:=fin_mc_private.own_transfer_candidate(ctx,bank,dest,'out.csv','csv',repeat('c',64),'in.csv','csv',repeat('d',64),x,y);
 IF res->>'replayed'<>'true' THEN RAISE EXCEPTION 'transfer replay failed'; END IF;
 BEGIN
  PERFORM fin_mc_private.own_transfer_candidate(ctx,bank,dest,'out.csv','csv',repeat('c',64),'in.csv','csv',repeat('d',64),x||jsonb_build_object('external_id','new-out','value','1.10'),y||jsonb_build_object('external_id','transfer-in','value','1.10'));
  RAISE EXCEPTION 'divergent second leg accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=bank)<>before_bank-9.50 OR (SELECT current_balance FROM public.financial_accounts WHERE id=dest)<>12.50 THEN RAISE EXCEPTION 'atomic rollback failed'; END IF;
 IF has_function_privilege('authenticated','fin_mc_private.settle_card_invoice_candidate(uuid,uuid,uuid,text,text,text,text,text,numeric,date,jsonb)','EXECUTE') OR has_function_privilege('authenticated','fin_mc_private.own_transfer_candidate(uuid,uuid,uuid,text,text,text,text,text,text,jsonb,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'candidate exposed'; END IF;
END $$;
-- Verify grouped facts cannot be modified individually, including by an
-- internal writer, and that ordinary ledger operations remain available.
DO $$
DECLARE ctx uuid:='10000000-0000-4000-8000-000000000005'; g fin_mc_private.own_transfer_groups%ROWTYPE; mid uuid;
BEGIN
 SELECT * INTO g FROM fin_mc_private.own_transfer_groups WHERE context_id=ctx;
 SELECT movement_id INTO mid FROM fin_mc_private.card_payment_parts WHERE context_id=ctx LIMIT 1;
 BEGIN UPDATE public.financial_entries SET value=value+1 WHERE id=g.debit_entry; RAISE EXCEPTION 'transfer entry mutable'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN DELETE FROM public.financial_movements WHERE entry_id=g.credit_entry; RAISE EXCEPTION 'transfer leg deleted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN UPDATE public.financial_movements SET import_external_id='other' WHERE id=mid; RAISE EXCEPTION 'composite evidence mutable'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF has_function_privilege('anon','public.fin_mc_personal_economic_totals_v1(uuid,date,date)','EXECUTE')
 OR has_function_privilege('anon','public.fin_mc_settle_card_invoice_v1(uuid,uuid,uuid,text,text,text,text,text,numeric,date,jsonb)','EXECUTE')
 OR has_function_privilege('anon','public.fin_mc_composite_history_v1(uuid,integer,integer)','EXECUTE')
 OR has_function_privilege('anon','public.fin_mc_composite_status_v1(uuid,uuid)','EXECUTE')
 OR has_function_privilege('anon','public.fin_mc_own_transfer_v1(uuid,uuid,uuid,text,text,text,text,text,text,jsonb,jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'anonymous candidate exposed'; END IF;
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE ctx uuid:='10000000-0000-4000-8000-000000000005'; res jsonb; bank uuid:='30000000-0000-4000-8000-000000000006';
BEGIN
 res:=public.fin_mc_personal_economic_totals_v1(ctx,current_date-2,current_date+2);
 IF (res->>'income')::numeric<>7.25 OR (res->>'expense')::numeric<>12 OR (res->>'count')::int<>4 THEN RAISE EXCEPTION 'economic neutrality failed: %',res; END IF;
 BEGIN PERFORM public.fin_mc_personal_economic_totals_v1('10000000-0000-4000-8000-000000000001',current_date-2,current_date); RAISE EXCEPTION 'business economic bypass'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.fin_mc_own_transfer_v1(ctx,bank,'30000000-0000-4000-8000-000000000001','a.csv','csv',repeat('a',64),'b.csv','csv',repeat('b',64),'{}','{}'); RAISE EXCEPTION 'cross-context accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000002',true);
DO $$ BEGIN
 BEGIN PERFORM public.fin_mc_personal_economic_totals_v1('10000000-0000-4000-8000-000000000005',current_date-2,current_date); RAISE EXCEPTION 'foreign context exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000003',true);
SELECT set_config('fixture.jwt','{"client_id":"90000000-0000-4000-8000-000000000001"}',true);
DO $$ BEGIN
 BEGIN PERFORM public.fin_mc_settle_card_invoice_v1('10000000-0000-4000-8000-000000000005','30000000-0000-4000-8000-000000000006',gen_random_uuid(),'a.csv','csv',repeat('a',64),'test','Pagamento',1,current_date,'[]'); RAISE EXCEPTION 'OAuth inherited composite authority'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT set_config('fixture.jwt','{"role":"authenticated"}',true);

-- Test the actual authenticated RPC boundary, including valid replays,
-- reversal of both kinds, preserved evidence and blocked reimport.
SELECT set_config('fixture.card_group',(SELECT id::text FROM fin_mc_private.card_payment_groups WHERE context_id='10000000-0000-4000-8000-000000000005' AND external_id='pay-1'),true);
SELECT set_config('fixture.transfer_group',(SELECT id::text FROM fin_mc_private.own_transfer_groups WHERE context_id='10000000-0000-4000-8000-000000000005' AND debit_external='transfer-out'),true);
SELECT set_config('fixture.card_id',(SELECT card_id::text FROM fin_mc_private.card_payment_groups WHERE id=current_setting('fixture.card_group')::uuid),true);
SELECT set_config('fixture.card_allocation',(SELECT allocation::text FROM fin_mc_private.card_payment_groups WHERE id=current_setting('fixture.card_group')::uuid),true);
SELECT set_config('fixture.dest_id',(SELECT to_id::text FROM fin_mc_private.own_transfer_groups WHERE id=current_setting('fixture.transfer_group')::uuid),true);
SELECT set_config('fixture.bank_before',(SELECT current_balance::text FROM public.financial_accounts WHERE id='30000000-0000-4000-8000-000000000006'),true);
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE ctx uuid:='10000000-0000-4000-8000-000000000005'; bank uuid:='30000000-0000-4000-8000-000000000006'; card uuid:=current_setting('fixture.card_id')::uuid; dest uuid:=current_setting('fixture.dest_id')::uuid; cg uuid:=current_setting('fixture.card_group')::uuid; tg uuid:=current_setting('fixture.transfer_group')::uuid; d date:=current_date-1;
 alloc jsonb:=current_setting('fixture.card_allocation')::jsonb; x jsonb; y jsonb; res jsonb;
BEGIN
 x:=jsonb_build_object('external_id','transfer-out','type','pagar','description','PIX enviado','value','2.50','movement_date',d,'due_date',d);
 y:=jsonb_build_object('external_id','transfer-in','type','receber','description','PIX recebido','value','2.50','movement_date',d,'due_date',d);
 res:=public.fin_mc_settle_card_invoice_v1(ctx,bank,card,'bank.csv','csv',repeat('b',64),'pay-1','Pagamento de fatura',7,d,alloc);
 IF res->>'replayed'<>'true' OR res->>'group_id'<>cg::text THEN RAISE EXCEPTION 'authenticated card replay failed'; END IF;
 res:=public.fin_mc_own_transfer_v1(ctx,bank,dest,'out.csv','csv',repeat('c',64),'in.csv','csv',repeat('d',64),x,y);
 IF res->>'replayed'<>'true' OR res->>'group_id'<>tg::text THEN RAISE EXCEPTION 'authenticated transfer replay failed'; END IF;
 res:=public.fin_mc_composite_status_v1(ctx);
 IF res->>'contract'<>'fin-mc-composite-v1' OR res->>'enabled'<>'true' OR res->>'context_id'<>ctx::text THEN RAISE EXCEPTION 'capability mismatch'; END IF;
 res:=public.fin_mc_composite_status_v1(ctx,cg);
 IF res#>>'{evidence,kind}'<>'card' OR res#>>'{evidence,bank_id}'<>bank::text OR res#>>'{evidence,reversed}'<>'false' OR (res#>>'{evidence,amount}')::numeric<>7 THEN RAISE EXCEPTION 'card evidence mismatch'; END IF;
 res:=public.fin_mc_composite_status_v1(ctx,tg);
 IF res#>>'{evidence,kind}'<>'transfer' OR res#>>'{evidence,to_id}'<>dest::text OR res#>>'{evidence,reversed}'<>'false' THEN RAISE EXCEPTION 'transfer evidence mismatch'; END IF;
 res:=public.fin_mc_composite_history_v1(ctx,1,0);
 IF (res->>'total')::int<>2 OR jsonb_array_length(res->'rows')<>1 OR res->>'offset'<>'0' THEN RAISE EXCEPTION 'history first page mismatch'; END IF;
 IF public.fin_mc_composite_history_v1(ctx,1,1)#>>'{rows,0,group_id}'=res#>>'{rows,0,group_id}' THEN RAISE EXCEPTION 'history pagination repeated group'; END IF;
 BEGIN PERFORM public.fin_mc_composite_history_v1(ctx,101,0); RAISE EXCEPTION 'invalid page accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.fin_mc_reverse_composite_v1(ctx,'card',cg,' '); RAISE EXCEPTION 'empty reversal reason accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 PERFORM set_config('fixture.jwt','{"client_id":"90000000-0000-4000-8000-000000000001"}',true);
 BEGIN PERFORM public.fin_mc_composite_status_v1(ctx,cg); RAISE EXCEPTION 'OAuth evidence accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.fin_mc_reverse_composite_v1(ctx,'card',cg,'OAuth forbidden'); RAISE EXCEPTION 'OAuth reversal accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('fixture.jwt','{"role":"authenticated"}',true);
 PERFORM set_config('fixture.uid','20000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.fin_mc_composite_history_v1(ctx); RAISE EXCEPTION 'foreign history accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.fin_mc_composite_status_v1(ctx,tg); RAISE EXCEPTION 'foreign evidence accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.fin_mc_reverse_composite_v1(ctx,'transfer',tg,'Foreign forbidden'); RAISE EXCEPTION 'foreign reversal accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('fixture.uid','20000000-0000-4000-8000-000000000003',true);
 res:=public.fin_mc_reverse_composite_v1(ctx,'card',cg,'Fixture correction');
 IF res->>'reversed'<>'true' OR res->>'replayed'<>'false' OR (res->>'bank_balance')::numeric<>current_setting('fixture.bank_before')::numeric+7 THEN RAISE EXCEPTION 'card reversal failed: %',res; END IF;
 res:=public.fin_mc_reverse_composite_v1(ctx,'card',cg,'Fixture correction');
 IF res->>'replayed'<>'true' THEN RAISE EXCEPTION 'card reversal replay failed'; END IF;
 BEGIN PERFORM public.fin_mc_settle_card_invoice_v1(ctx,bank,card,'bank.csv','csv',repeat('b',64),'pay-1','Pagamento de fatura',7,d,alloc); RAISE EXCEPTION 'reversed card replay accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 res:=public.fin_mc_reverse_composite_v1(ctx,'transfer',tg,'Fixture correction');
 IF res->>'reversed'<>'true' OR (res->>'from_balance')::numeric<>current_setting('fixture.bank_before')::numeric+9.50 OR (res->>'to_balance')::numeric<>10 THEN RAISE EXCEPTION 'transfer reversal failed: %',res; END IF;
 res:=public.fin_mc_reverse_composite_v1(ctx,'transfer',tg,'Fixture correction');
 IF res->>'replayed'<>'true' THEN RAISE EXCEPTION 'transfer reversal replay failed'; END IF;
 res:=public.fin_mc_composite_history_v1(ctx);
 IF (SELECT count(*) FROM jsonb_array_elements(res->'rows') AS history_row(evidence) WHERE history_row.evidence->>'reversed'='true')<>2 THEN RAISE EXCEPTION 'history reversed groups missing'; END IF;
 IF public.fin_mc_composite_status_v1(ctx,cg)#>>'{evidence,reversed}'<>'true' OR public.fin_mc_composite_status_v1(ctx,tg)#>>'{evidence,reversed}'<>'true' THEN RAISE EXCEPTION 'reversal evidence mismatch'; END IF;
 BEGIN PERFORM public.fin_mc_own_transfer_v1(ctx,bank,dest,'out.csv','csv',repeat('c',64),'in.csv','csv',repeat('d',64),x,y); RAISE EXCEPTION 'reversed transfer replay accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 res:=public.fin_mc_personal_economic_totals_v1(ctx,current_date-2,current_date+2);
 IF (res->>'income')::numeric<>7.25 OR (res->>'expense')::numeric<>12 OR (res->>'count')::int<>4 THEN RAISE EXCEPTION 'economic neutrality after reversal failed: %',res; END IF;
END $$;
RESET ROLE;
DO $$
DECLARE ctx uuid:='10000000-0000-4000-8000-000000000005'; bank uuid:='30000000-0000-4000-8000-000000000006'; g fin_mc_private.own_transfer_groups%ROWTYPE;
BEGIN
 IF (SELECT count(*) FROM fin_mc_private.composite_reversals WHERE context_id=ctx AND completed_at IS NOT NULL)<>2 OR (SELECT current_balance FROM public.financial_accounts WHERE id=bank)<>current_setting('fixture.bank_before')::numeric+9.50 THEN RAISE EXCEPTION 'reversal audit or balance mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM public.financial_entries WHERE context_id=ctx AND id IN (SELECT (x->>'entry_id')::uuid FROM jsonb_array_elements(current_setting('fixture.card_allocation')::jsonb) x) AND (value_paid<>0 OR payment_date IS NOT NULL)) THEN RAISE EXCEPTION 'card obligations not reopened'; END IF;
 SELECT * INTO g FROM fin_mc_private.own_transfer_groups WHERE id=current_setting('fixture.transfer_group')::uuid;
 IF (SELECT count(*) FROM public.financial_entries WHERE context_id=ctx AND id IN(g.debit_entry,g.credit_entry) AND lifecycle_status='cancelled' AND value_paid=0)<>2 THEN RAISE EXCEPTION 'transfer legs not cancelled'; END IF;
 BEGIN UPDATE public.financial_entries SET lifecycle_status='active' WHERE id=g.debit_entry; RAISE EXCEPTION 'reversed transfer leg mutable'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM fin_mc_private.import_new_facts(ctx,bank,'bank','out.csv','csv',repeat('c',64),jsonb_build_array(jsonb_build_object('external_id','transfer-out','type','pagar','description','PIX enviado','value','2.50','movement_date',current_date-1,'due_date',current_date-1)),NULL);
  RAISE EXCEPTION 'reversed bank identity reused';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 IF has_function_privilege('anon','public.fin_mc_reverse_composite_v1(uuid,text,uuid,text)','EXECUTE') OR has_function_privilege('authenticated','fin_mc_private.reverse_composite_candidate(uuid,text,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'reversal authority exposed'; END IF;
END $$;

\echo FIN-MC E02.5.3.2 composite settlement candidate fixture passed
