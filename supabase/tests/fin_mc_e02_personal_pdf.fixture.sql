-- Disposable E02.5.4: exact tracked migration, existing engines and synthetic PDF facts.
\ir ../../drizzle/migrations/0089_fin_mc_personal_pdf.sql
SAVEPOINT personal_pdf_test;
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.jwt','{"role":"authenticated"}',true);
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE ctx uuid:='10000000-0000-4000-8000-000000000005'; bank uuid:='30000000-0000-4000-8000-000000000006'; card uuid:=gen_random_uuid(); dest uuid:=gen_random_uuid(); cat uuid:=gen_random_uuid(); obligation uuid:=gen_random_uuid(); d date:=current_date-1;
 r jsonb; rows jsonb; alloc jsonb; eid uuid; x jsonb; y jsonb; initial numeric;
BEGIN
 SELECT current_balance INTO initial FROM public.financial_accounts WHERE id=bank;
 PERFORM public.fin_mc_personal_create_account_v1(ctx,card,'PDF card fixture','cartao',0,NULL,'PDF fixture');
 PERFORM public.fin_mc_personal_create_account_v1(ctx,dest,'PDF bank fixture','banco',30,current_date-2,'PDF fixture');
 PERFORM public.fin_mc_personal_create_category_v1(ctx,cat,'PDF purchase fixture','pagar');
 rows:=jsonb_build_array(jsonb_build_object('external_id','pdf:'||repeat('1',64),'type','receber','description','PDF deposit','value','13.27','movement_date',d,'due_date',d));
 r:=public.fin_mc_import_new_facts_v1(ctx,bank,'bank','fixture.pdf','pdf',repeat('a',64),rows);
 IF r->>'new_count'<>'1' OR (r->>'balance_after')::numeric<>initial+13.27 THEN RAISE EXCEPTION 'PDF bank write mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.financial_movements WHERE id=(r#>>'{rows,0,movement_id}')::uuid AND import_file_type='pdf' AND import_file_name='fixture.pdf') THEN RAISE EXCEPTION 'PDF provenance lost'; END IF;
 r:=public.fin_mc_import_new_facts_v1(ctx,bank,'bank','renamed.pdf','pdf',repeat('b',64),rows);
 IF r->>'new_count'<>'0' OR (r->>'balance_after')::numeric<>initial+13.27 THEN RAISE EXCEPTION 'PDF replay mismatch'; END IF;
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1(ctx,bank,'bank','fixture.ofx','ofx',repeat('c',64),jsonb_build_array((rows->0)||jsonb_build_object('external_id','ofx:duplicate')));
  RAISE EXCEPTION 'cross-format duplicate accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1(ctx,bank,'bank','fake.csv','pdf',repeat('a',64),rows);
  RAISE EXCEPTION 'false PDF provenance accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
  PERFORM public.fin_mc_import_new_facts_v1(ctx,bank,'bank','fixture.pdf','pdf',repeat('a',64),jsonb_build_array((rows->0)||jsonb_build_object('external_id','unverified-id')));
  RAISE EXCEPTION 'invalid PDF identity accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 -- Existing obligation, not another expense.
 r:=public.fin_mc_record_manual_obligation_v1(ctx,obligation,'pagar','PDF existing obligation',19.41,current_date,bank,NULL);
 obligation:=(r->>'entry_id')::uuid;
 r:=public.fin_mc_reconcile_bank_fact_v1(ctx,bank,'entry',obligation,'fixture.pdf','pdf',repeat('a',64),'pdf:'||repeat('2',64),'pagar','PDF existing obligation',19.41,d);
 IF (r->>'balance_after')::numeric<>initial+13.27-19.41 OR (SELECT value_paid FROM public.financial_entries WHERE id=obligation)<>19.41 THEN RAISE EXCEPTION 'PDF reconciliation mismatch'; END IF;
 -- Purchase from PDF card, no cash movement.
 rows:=jsonb_build_array(jsonb_build_object('external_id','pdf:'||repeat('3',64),'type','pagar','description','PDF card purchase','value','17.83','movement_date',d,'due_date',current_date+2,'category_id',cat));
 r:=public.fin_mc_import_new_facts_v1(ctx,card,'card','invoice.pdf','pdf',repeat('b',64),rows);
 eid:=(r#>>'{rows,0,entry_id}')::uuid;
 IF r->>'new_count'<>'1' OR r#>>'{rows,0,movement_id}' IS NOT NULL OR (r->>'balance_before')::numeric<>(r->>'balance_after')::numeric OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=eid AND import_file_type='pdf' AND value_paid=0) THEN RAISE EXCEPTION 'PDF card import mismatch'; END IF;
 alloc:=jsonb_build_array(jsonb_build_object('entry_id',eid,'amount',17.83));
 r:=public.fin_mc_settle_card_invoice_v1(ctx,bank,card,'fixture.pdf','pdf',repeat('a',64),'pdf:'||repeat('4',64),'Pagamento fatura PDF',17.83,d,alloc);
 IF (r->>'balance_after')::numeric<>initial+13.27-19.41-17.83 OR (SELECT value_paid FROM public.financial_entries WHERE id=eid)<>17.83 THEN RAISE EXCEPTION 'PDF settlement mismatch'; END IF;
 -- Transfer: both legs use original PDF provenance and existing atomic writer.
 x:=jsonb_build_object('external_id','pdf:'||repeat('5',64),'type','pagar','description','PIX enviado PDF','value','2.61','movement_date',d,'due_date',d);
 y:=jsonb_build_object('external_id','pdf:'||repeat('6',64),'type','receber','description','PIX recebido PDF','value','2.61','movement_date',d,'due_date',d);
 r:=public.fin_mc_own_transfer_v1(ctx,bank,dest,'fixture.pdf','pdf',repeat('a',64),'destination.pdf','pdf',repeat('c',64),x,y);
 IF (r->>'from_balance')::numeric<>initial+13.27-19.41-17.83-2.61 OR (r->>'to_balance')::numeric<>32.61 THEN RAISE EXCEPTION 'PDF transfer mismatch'; END IF;
END $$;
RESET ROLE;
ROLLBACK TO SAVEPOINT personal_pdf_test;
RELEASE SAVEPOINT personal_pdf_test;
\echo PASS E02.5.4 PDF provenance, existing engines, replay and duplicate protection
