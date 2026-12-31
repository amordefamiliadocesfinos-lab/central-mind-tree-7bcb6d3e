BEGIN;
DO $$
DECLARE
 expense uuid:='11111111-1111-4111-8111-111111111111';
 physical uuid:='22222222-2222-4222-8222-222222222222';
 sealed uuid:='92088a70-8cc0-40ef-a39d-564603df6866';
 pp uuid:='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 loc uuid:='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 po uuid:=gen_random_uuid(); r uuid:=gen_random_uuid();
 x uuid:=gen_random_uuid(); y uuid:=gen_random_uuid(); z uuid:=gen_random_uuid();
 po2 uuid:=gen_random_uuid(); r2 uuid:=gen_random_uuid(); x2 uuid:=gen_random_uuid();
 result jsonb;
BEGIN
 IF NOT (SELECT expense_only FROM public.purchase_presentations WHERE id=pp) THEN RAISE EXCEPTION 'Default not recovered from explicit snapshot'; END IF;
 INSERT INTO purchase_orders VALUES(po,'confirmado'),(po2,'confirmado');
 INSERT INTO purchase_order_items(id,purchase_order_id,product_id,purchase_presentation_id,purchase_unit_label,presentation_snapshot) VALUES
 (x,po,expense,pp,'lote','{}'),(y,po,physical,NULL,'un','{}'),
 (z,po,sealed,'820dead8-61a6-4b54-8b5a-8c6d15b5303e','saco','{}'),
 (x2,po2,expense,pp,'lote','{}');
 IF (SELECT presentation_snapshot->'expense_only' FROM purchase_order_items WHERE id=x) IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Snapshot not inherited'; END IF;
 UPDATE purchase_presentations SET expense_only=false WHERE id=pp;
 IF (SELECT presentation_snapshot->'expense_only' FROM purchase_order_items WHERE id=x) IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Snapshot altered by master edit'; END IF;
 INSERT INTO purchase_receipts(id,purchase_order_id,status,storage_location_id) VALUES(r,po,'draft',loc),(r2,po2,'draft',loc);
 BEGIN
 INSERT INTO purchase_receipt_items VALUES(gen_random_uuid(),r,x,1,1);
 RAISE EXCEPTION 'expense positive allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%Quantidade física incompatível%' THEN RAISE; END IF; END;
 BEGIN
 INSERT INTO purchase_receipt_items VALUES(gen_random_uuid(),r,y,0,1);
 RAISE EXCEPTION 'physical zero allowed';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%Quantidade física incompatível%' THEN RAISE; END IF; END;
 INSERT INTO purchase_receipt_items VALUES(gen_random_uuid(),r,x,0,1),(gen_random_uuid(),r,y,2,1),(gen_random_uuid(),r,z,25000,1),(gen_random_uuid(),r2,x2,0,1);
 result:=public.confirm_purchase_receipt_unguarded_01b(r);
 IF (result->>'movement_count')::int<>2 OR result->>'purchase_order_status'<>'recebido' THEN RAISE EXCEPTION 'mixed receipt failed: %',result; END IF;
 IF (SELECT quantity FROM inventory WHERE product_id=expense)<>1 OR EXISTS (SELECT 1 FROM inventory_movements WHERE product_id=expense) THEN RAISE EXCEPTION 'past or new expense stock changed'; END IF;
 IF (SELECT quantity FROM inventory WHERE product_id=physical)<>2 OR (SELECT count(*) FROM glucodry_sealed_events)<>1 THEN RAISE EXCEPTION 'physical routing lost'; END IF;
 result:=public.confirm_purchase_receipt_unguarded_01b(r);
 IF result->>'already_confirmed'<>'true' OR result->>'movement_count'<>'0' THEN RAISE EXCEPTION 'receipt replay failed'; END IF;
 result:=public.confirm_purchase_receipt_unguarded_01b(r2);
 IF result->>'movement_count'<>'0' OR result->>'purchase_order_status'<>'recebido' THEN RAISE EXCEPTION 'expense only receipt failed'; END IF;
 IF ope_economic_private.capture_b9_capital()<>2 THEN RAISE EXCEPTION 'B9 expense-only reference not excluded'; END IF;
 IF has_function_privilege('authenticated','public.confirm_purchase_receipt_unguarded_01b(uuid)','EXECUTE') THEN RAISE EXCEPTION 'private receipt writer accidentally exposed'; END IF;
END $$;
ROLLBACK;
