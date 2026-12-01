\set ON_ERROR_STOP on
-- Separate disposable database; roles created by the D1 fixture are reused.
CREATE SCHEMA auth;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$SELECT NULL::text$$;
CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,name text NOT NULL,type text NOT NULL,is_active boolean NOT NULL,current_balance numeric NOT NULL);
CREATE TABLE public.financial_entries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),type text NOT NULL CHECK(type IN('pagar','receber')),description text NOT NULL,
 value numeric NOT NULL,value_paid numeric NOT NULL DEFAULT 0,due_date date NOT NULL,payment_date date,original_due_date date,
 account_id uuid REFERENCES public.financial_accounts,category_id uuid,contact_id uuid,order_id uuid,notes text,
 lifecycle_status text NOT NULL DEFAULT 'active',is_conciliated boolean NOT NULL DEFAULT false,conciliated_at timestamptz,updated_at timestamptz DEFAULT now(),
 import_source text,import_file_name text,import_file_type text,imported_at timestamptz,import_hash text,import_external_id text
);
CREATE UNIQUE INDEX uniq_financial_entries_import_hash ON public.financial_entries(import_hash) WHERE import_hash IS NOT NULL;
CREATE TABLE public.financial_movements(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),entry_id uuid NOT NULL REFERENCES public.financial_entries,account_id uuid REFERENCES public.financial_accounts,value numeric NOT NULL,movement_date date NOT NULL,notes text);
CREATE FUNCTION public.fixture_movement_effect() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.value=13.37 AND (NEW.account_id='00000000-0000-0000-0000-000000000012' OR NEW.notes='Importado via extrato') THEN RAISE EXCEPTION 'injected movement failure'; END IF;
 UPDATE public.financial_entries SET value_paid=(SELECT sum(value) FROM public.financial_movements WHERE entry_id=NEW.entry_id) WHERE id=NEW.entry_id;
 UPDATE public.financial_accounts SET current_balance=current_balance+CASE WHEN (SELECT type FROM public.financial_entries WHERE id=NEW.entry_id)='receber' THEN NEW.value ELSE -NEW.value END WHERE id=NEW.account_id;
 RETURN NEW;
END $$;
CREATE TRIGGER fixture_movement_effect AFTER INSERT ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION public.fixture_movement_effect();
-- Canonical identities needed by the manual receipt candidate.
CREATE TABLE public.digital_platforms(id uuid PRIMARY KEY,name text NOT NULL);
CREATE TABLE public.channel_accounts(id uuid PRIMARY KEY,name text NOT NULL,platform_id uuid NOT NULL REFERENCES public.digital_platforms,is_active boolean NOT NULL);
CREATE TABLE public.financial_categories(id uuid PRIMARY KEY,name text NOT NULL,type text NOT NULL,is_active boolean NOT NULL);
ALTER TABLE public.financial_entries ADD COLUMN issue_date date, ADD COLUMN competence_date date, ADD COLUMN sales_channel text, ADD COLUMN marketplace_account text, ADD COLUMN channel_account_id uuid REFERENCES public.channel_accounts, ADD COLUMN platform_id uuid REFERENCES public.digital_platforms, ADD COLUMN purchase_order_id uuid;
INSERT INTO public.digital_platforms VALUES ('00000000-0000-0000-0000-000000000020','Shopee'),('00000000-0000-0000-0000-000000000025','Outro canal');
INSERT INTO public.channel_accounts VALUES
 ('00000000-0000-0000-0000-000000000021','Loja A','00000000-0000-0000-0000-000000000020',true),
 ('00000000-0000-0000-0000-000000000022','Loja B','00000000-0000-0000-0000-000000000020',true),
 ('00000000-0000-0000-0000-000000000023','Inativa','00000000-0000-0000-0000-000000000020',false),
 ('00000000-0000-0000-0000-000000000026','Outro','00000000-0000-0000-0000-000000000025',true);
INSERT INTO public.financial_categories VALUES ('00000000-0000-0000-0000-000000000024','Vendas','receber',true);
-- Isolate metadata from the obsolete, unsafe reconciliation RPC.
\ir ../../docs/architecture/proposals/FIN_E3_MOVEMENT_METADATA_CANDIDATE_NAO_APLICAR.sql
\ir ../../docs/architecture/proposals/FIN_E3_ATOMIC_WRITERS_CANDIDATE_NAO_APLICAR.sql
INSERT INTO public.financial_accounts VALUES
 ('00000000-0000-0000-0000-000000000011','Caixa','caixa',true,100.005),
 ('00000000-0000-0000-0000-000000000012','Banco','banco',true,200),
 ('00000000-0000-0000-0000-000000000013','Cartão','cartao',true,0),
 ('00000000-0000-0000-0000-000000000014','Inativo','banco',false,0);
DO $$
DECLARE a uuid:='00000000-0000-0000-0000-000000000011'; b uuid:='00000000-0000-0000-0000-000000000012'; card uuid:='00000000-0000-0000-0000-000000000013';
 k uuid:=gen_random_uuid(); d date:='2026-11-30'; first jsonb; retry jsonb; before_entries integer; before_movements integer;
BEGIN
 first:=public.fin_e3_transfer_candidate(k,a,b,10.29,d,'fixture');
 retry:=public.fin_e3_transfer_candidate(k,a,b,10.29,d,'fixture');
 IF (retry->>'replayed')::boolean IS DISTINCT FROM true OR first->>'debit'<>retry->>'debit' OR (SELECT count(*) FROM public.financial_movements)<>2
 OR (SELECT current_balance FROM public.financial_accounts WHERE id=a)<>89.715 OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>210.29 THEN RAISE EXCEPTION 'transfer replay/readback mismatch'; END IF;
 BEGIN PERFORM public.fin_e3_transfer_candidate(k,a,b,11,d,'fixture'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'transfer replay conflict' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_e3_transfer_candidate(gen_random_uuid(),a,b,13.37,d,'fixture'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'injected movement failure' THEN RAISE; END IF; END;
 IF (SELECT count(*) FROM public.financial_entries)<>2 OR (SELECT count(*) FROM public.financial_movements)<>2 OR (SELECT current_balance FROM public.financial_accounts WHERE id=a)<>89.715 OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>210.29 THEN RAISE EXCEPTION 'transfer rollback mismatch'; END IF;
 BEGIN PERFORM public.fin_e3_transfer_candidate(gen_random_uuid(),a,card,1,d,'fixture'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid transfer accounts' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_e3_transfer_candidate(gen_random_uuid(),a,b,0.001,d,'fixture'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid transfer' THEN RAISE; END IF; END;
 first:=public.fin_e3_import_new_candidate(b,'receber',25.10,d,repeat('a',64),'Crédito confirmado',NULL,NULL,'FITID-1','fixture.ofx','ofx');
 retry:=public.fin_e3_import_new_candidate(b,'receber',25.10,d,repeat('a',64),'Crédito confirmado',NULL,NULL,'FITID-1','another.ofx','ofx');
 IF (retry->>'replayed')::boolean IS DISTINCT FROM true OR first->>'entry_id'<>retry->>'entry_id' OR first->>'movement_id'<>retry->>'movement_id' OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>235.39 THEN RAISE EXCEPTION 'bank import replay mismatch'; END IF;
 BEGIN PERFORM public.fin_e3_import_new_candidate(b,'receber',25.11,d,repeat('a',64),'Crédito confirmado',NULL,NULL,'FITID-1','fixture.ofx','ofx'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'import replay conflict' THEN RAISE; END IF; END;
 first:=public.fin_e3_import_new_candidate(card,'pagar',30,d,repeat('b',64),'Compra cartão',NULL,NULL,NULL,'fixture.csv','csv');
 retry:=public.fin_e3_import_new_candidate(card,'pagar',30,d,repeat('b',64),'Compra cartão',NULL,NULL,NULL,'fixture.csv','csv');
 IF (retry->>'replayed')::boolean IS DISTINCT FROM true OR first->>'movement_id' IS NOT NULL OR (SELECT value_paid FROM public.financial_entries WHERE id=(first->>'entry_id')::uuid)<>0 OR (SELECT current_balance FROM public.financial_accounts WHERE id=card)<>0 THEN RAISE EXCEPTION 'card import is not open obligation'; END IF;
 SELECT count(*) INTO before_entries FROM public.financial_entries;SELECT count(*) INTO before_movements FROM public.financial_movements;
 BEGIN PERFORM public.fin_e3_import_new_candidate(b,'pagar',13.37,d,repeat('c',64),'Falha',NULL,NULL,NULL,'fixture.csv','csv'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'injected movement failure' THEN RAISE; END IF; END;
 IF (SELECT count(*) FROM public.financial_entries)<>before_entries OR (SELECT count(*) FROM public.financial_movements)<>before_movements OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>235.39 THEN RAISE EXCEPTION 'bank import rollback mismatch'; END IF;
 -- A legacy obligation without its corresponding movement must not be auto-repaired on replay.
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id,import_hash,import_source) VALUES('receber','Órfão',10,d,b,repeat('d',64),'extrato_arquivo');
 BEGIN PERFORM public.fin_e3_import_new_candidate(b,'receber',10,d,repeat('d',64),'Órfão',NULL,NULL,NULL,'fixture.csv','csv'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'import replay conflict' THEN RAISE; END IF; END;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) r(role_name) WHERE has_function_privilege(role_name,'public.fin_e3_transfer_candidate(uuid,uuid,uuid,numeric,date,text)','EXECUTE') OR has_function_privilege(role_name,'public.fin_e3_import_new_candidate(uuid,text,numeric,date,text,text,uuid,uuid,text,text,text)','EXECUTE')) THEN RAISE EXCEPTION 'candidate execute leak'; END IF;
 RAISE NOTICE 'PASS E3 candidates: exact transfer, replay, collisions, rollback, bank and card semantics, orphan rejection and no API execution';
END $$;

DO $$
DECLARE b uuid:='00000000-0000-0000-0000-000000000012'; card uuid:='00000000-0000-0000-0000-000000000013'; d date:='2026-11-30';
 e uuid; mid uuid; res jsonb; c1 uuid;c2 uuid;c3 uuid;c4 uuid; k uuid:=gen_random_uuid(); items jsonb; before_balance numeric; before_count int;
BEGIN
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id) VALUES('receber','Revisão',100,d,b) RETURNING id INTO e;
 INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date,notes) VALUES(e,b,40,d,'legacy') RETURNING id INTO mid;
 SELECT current_balance INTO before_balance FROM public.financial_accounts WHERE id=b;
 BEGIN PERFORM public.fin_e3_reconcile_candidate('movement',NULL,mid,b,'receber',40,d+1,repeat('0',64),NULL); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'incompatible existing movement' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_e3_reconcile_candidate('entry',e,NULL,b,'receber',61,d,repeat('0',64),NULL); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'reconciliation exceeds remaining' THEN RAISE; END IF; END;
 res:=public.fin_e3_reconcile_candidate('entry',e,NULL,b,'receber',60,d,repeat('e',64),NULL);
 IF (SELECT value_paid FROM public.financial_entries WHERE id=e)<>100 OR (SELECT is_conciliated FROM public.financial_entries WHERE id=e) OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>before_balance+60 THEN RAISE EXCEPTION 'partial evidence mismatch'; END IF;
 SELECT count(*) INTO before_count FROM public.financial_movements;
 res:=public.fin_e3_reconcile_candidate('movement',NULL,mid,b,'receber',40,d,repeat('f',64),NULL);
 IF (res->>'movement_id')::uuid<>mid OR NOT (SELECT is_conciliated FROM public.financial_entries WHERE id=e) OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>before_balance+60 OR (SELECT count(*) FROM public.financial_movements)<>before_count THEN RAISE EXCEPTION 'existing evidence mismatch'; END IF;
 res:=public.fin_e3_reconcile_candidate('movement',NULL,mid,b,'receber',40,d,repeat('f',64),NULL);
 IF (res->>'replayed')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'reconciliation replay mismatch'; END IF;
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id) VALUES('pagar','Compra A',25,d,card) RETURNING id INTO c1;
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id) VALUES('pagar','Compra B',30,d,card) RETURNING id INTO c2;
 items:=jsonb_build_array(jsonb_build_object('id',c1,'value',25,'paid',0,'due_date',d),jsonb_build_object('id',c2,'value',30,'paid',0,'due_date',d));
 SELECT current_balance INTO before_balance FROM public.financial_accounts WHERE id=b;
 SELECT count(*) INTO before_count FROM public.financial_movements;
 res:=public.fin_e3_invoice_candidate(k,card,b,d,d,d,items);
 IF (res->>'count')::integer<>2 OR (SELECT count(*) FROM public.financial_entries WHERE id IN(c1,c2) AND value_paid=value AND payment_date=d)<>2 OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>before_balance-55 OR (SELECT current_balance FROM public.financial_accounts WHERE id=card)<>0 OR (SELECT count(*) FROM public.financial_movements)<>before_count+2 THEN RAISE EXCEPTION 'invoice mismatch'; END IF;
 res:=public.fin_e3_invoice_candidate(k,card,b,d,d,d,items);
 IF (res->>'replayed')::boolean IS DISTINCT FROM true OR (SELECT count(*) FROM public.financial_movements)<>before_count+2 THEN RAISE EXCEPTION 'invoice replay mismatch'; END IF;
 BEGIN PERFORM public.fin_e3_invoice_candidate(k,card,b,d,d,d,jsonb_build_array(items->0)); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invoice replay conflict' THEN RAISE; END IF; END;
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id) VALUES('pagar','Compra C',20,d,card) RETURNING id INTO c3;
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id) VALUES('pagar','Compra D',13.37,d,card) RETURNING id INTO c4;
 items:=jsonb_build_array(jsonb_build_object('id',c3,'value',20,'paid',0,'due_date',d),jsonb_build_object('id',c4,'value',13.37,'paid',0,'due_date',d));
 BEGIN PERFORM public.fin_e3_invoice_candidate(k,card,b,d,d,d,items); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invoice replay conflict' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_e3_invoice_candidate(gen_random_uuid(),card,b,d,d,d,items); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'injected movement failure' THEN RAISE; END IF; END;
 IF (SELECT count(*) FROM public.financial_entries WHERE id IN(c3,c4) AND value_paid=0 AND payment_date IS NULL)<>2 OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>before_balance-55 OR (SELECT count(*) FROM public.financial_movements)<>before_count+2 THEN RAISE EXCEPTION 'invoice rollback mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) r(role_name) WHERE has_function_privilege(role_name,'public.fin_e3_reconcile_candidate(text,uuid,uuid,uuid,text,numeric,date,text,text)','EXECUTE') OR has_function_privilege(role_name,'public.fin_e3_invoice_candidate(uuid,uuid,uuid,date,date,date,jsonb)','EXECUTE')) THEN RAISE EXCEPTION 'candidate execute leak'; END IF;
 RAISE NOTICE 'PASS E3 reconciliation and invoice: full evidence, exact identity, idempotency, request collision and atomic rollback';
END $$;

DO $$
DECLARE a uuid:='00000000-0000-0000-0000-000000000011'; b uuid:='00000000-0000-0000-0000-000000000012'; card uuid:='00000000-0000-0000-0000-000000000013';
 shop uuid:='00000000-0000-0000-0000-000000000021'; other uuid:='00000000-0000-0000-0000-000000000022'; d date:='2026-11-30'; e uuid; res jsonb; bal numeric; n int; m int;
BEGIN
 SELECT current_balance INTO bal FROM public.financial_accounts WHERE id=b;
 res:=public.fin_e3_manual_shopee_receipt_candidate(shop,b,d,463.22,true);
 IF res->>'entry_id'<>'6097be16-e1ac-8ad0-a6a1-438fb8ef7cfd' OR (res->>'replayed')::boolean IS DISTINCT FROM false
 OR NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=(res->>'entry_id')::uuid AND channel_account_id=shop AND sales_channel='shopee' AND value=463.22 AND value_paid=463.22 AND payment_date=d AND NOT is_conciliated AND order_id IS NULL AND purchase_order_id IS NULL)
 OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>bal+463.22 THEN RAISE EXCEPTION 'manual receipt result mismatch'; END IF;
 SELECT count(*) INTO n FROM public.financial_entries; SELECT count(*) INTO m FROM public.financial_movements;
 BEGIN PERFORM public.fin_e3_manual_shopee_receipt_candidate(shop,a,d,463.22,true); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'manual receipt requires review' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_e3_manual_shopee_receipt_candidate(shop,b,d,13.37,true); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'injected movement failure' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_e3_manual_shopee_receipt_candidate(shop,b,d,0.001,true); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid manual receipt' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_e3_manual_shopee_receipt_candidate(shop,b,d,77,false); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid manual receipt' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_e3_manual_shopee_receipt_candidate(shop,card,d,77,true); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid receipt identities' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_e3_manual_shopee_receipt_candidate('00000000-0000-0000-0000-000000000023',b,d,77,true); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid receipt identities' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_e3_manual_shopee_receipt_candidate('00000000-0000-0000-0000-000000000026',b,d,77,true); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid receipt identities' THEN RAISE; END IF; END;
 IF (SELECT count(*) FROM public.financial_entries)<>n OR (SELECT count(*) FROM public.financial_movements)<>m OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>bal+463.22 THEN RAISE EXCEPTION 'manual receipt rollback mismatch'; END IF;
 -- Identified different shop can post its own equal credit.
 res:=public.fin_e3_manual_shopee_receipt_candidate(other,a,d,463.22,true);
 IF NOT EXISTS(SELECT 1 FROM public.financial_entries WHERE id=(res->>'entry_id')::uuid AND channel_account_id=other AND account_id=a) THEN RAISE EXCEPTION 'distinct shop mismatch'; END IF;
 -- Unknown historical origin must block; never repair an orphan implicitly.
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id,marketplace_account) VALUES('receber','Legado',78,d,b,'Shopee antigo') RETURNING id INTO e;
 INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date) VALUES(e,b,78,d);
 BEGIN PERFORM public.fin_e3_manual_shopee_receipt_candidate(shop,a,d,78,true); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'manual receipt requires review' THEN RAISE; END IF; END;
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id,channel_account_id,sales_channel) VALUES('receber','Pendente',79,d,b,shop,'shopee');
 BEGIN PERFORM public.fin_e3_manual_shopee_receipt_candidate(shop,a,d,79,true); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'manual receipt requires review' THEN RAISE; END IF; END;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) r(role_name) WHERE has_function_privilege(role_name,'public.fin_e3_manual_shopee_receipt_candidate(uuid,uuid,date,numeric,boolean)','EXECUTE')) THEN RAISE EXCEPTION 'manual receipt API grant leak'; END IF;
 RAISE NOTICE 'PASS manual receipt: browser UUID parity, canonical identities, exact cash, duplicate protection and atomic rollback';
END $$;

-- Reproduce the inspected permissive table ACL and two RPC signatures in the lab.
-- RPC stubs test only ACL; no CRM data, no claim of full CRM compatibility.
GRANT ALL ON TABLE public.financial_accounts,public.financial_entries,public.financial_movements TO anon,authenticated,service_role;
ALTER TABLE public.financial_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_movements ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_open ON public.financial_accounts FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY fixture_open ON public.financial_entries FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY fixture_open ON public.financial_movements FOR ALL USING (true) WITH CHECK (true);
CREATE FUNCTION public.merge_contacts(uuid,uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $stub$ SELECT '{}'::jsonb $stub$;
CREATE FUNCTION public.recalculate_contact_payment_metrics(uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $stub$ BEGIN RETURN; END $stub$;
GRANT EXECUTE ON FUNCTION public.merge_contacts(uuid,uuid),public.recalculate_contact_payment_metrics(uuid) TO PUBLIC,anon,authenticated,service_role;
\ir ../../docs/architecture/proposals/FIN_ANON_CONTAINMENT_NAO_APLICAR.sql
DO $test$
DECLARE tbl text; priv text; api_role text; fn text;
BEGIN
 FOREACH api_role IN ARRAY ARRAY['authenticated','service_role'] LOOP
  FOREACH tbl IN ARRAY ARRAY['public.financial_accounts','public.financial_entries','public.financial_movements'] LOOP
   FOREACH priv IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE'] LOOP
    IF NOT has_table_privilege(api_role,tbl,priv) THEN RAISE EXCEPTION 'existing ACL lost'; END IF;
   END LOOP;
  END LOOP;
  FOREACH fn IN ARRAY ARRAY['public.merge_contacts(uuid,uuid)','public.recalculate_contact_payment_metrics(uuid)'] LOOP
   IF NOT has_function_privilege(api_role,fn,'EXECUTE') THEN RAISE EXCEPTION 'existing RPC ACL lost'; END IF;
  END LOOP;
 END LOOP;
END
$test$;
BEGIN;
SET LOCAL ROLE anon;
DO $test$
BEGIN
 BEGIN PERFORM count(*) FROM public.financial_accounts; RAISE EXCEPTION 'anonymous read allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.financial_entries SET notes=notes WHERE false; RAISE EXCEPTION 'anonymous update allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM count(*) FROM public.financial_movements; RAISE EXCEPTION 'anonymous movement read allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.merge_contacts(NULL,NULL); RAISE EXCEPTION 'anonymous merge allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.recalculate_contact_payment_metrics(NULL); RAISE EXCEPTION 'anonymous metrics allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END
$test$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $test$
BEGIN
 PERFORM count(*) FROM public.financial_accounts;
 PERFORM count(*) FROM public.financial_movements;
 UPDATE public.financial_entries SET notes=notes WHERE false;
 PERFORM public.merge_contacts(NULL,NULL);
 PERFORM public.recalculate_contact_payment_metrics(NULL);
END
$test$;
ROLLBACK;
DO $test$ BEGIN RAISE NOTICE 'PASS anonymous containment: denied direct access and RPC execution; existing authenticated/service ACL preserved (synthetic lab only)'; END $test$;

DO $$
DECLARE a uuid:='00000000-0000-0000-0000-000000000011'; b uuid:='00000000-0000-0000-0000-000000000012'; d date:='2026-11-30';
 e uuid; m uuid; res jsonb; before_balance numeric; before_count int; h text:=repeat('19',32); h2 text:=repeat('29',32);
BEGIN
 IF to_regprocedure('public.reconcile_imported_financial_line(text,uuid,uuid,uuid,text,numeric,date,text,text,text)') IS NOT NULL THEN RAISE EXCEPTION 'obsolete RPC installed'; END IF;
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id) VALUES('receber','Mixed accounts',100,d,NULL) RETURNING id INTO e;
 INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date,notes) VALUES(e,a,40,d,'legacy') RETURNING id INTO m;
 PERFORM public.fin_e3_reconcile_candidate('movement',NULL,m,a,'receber',40,d,h,NULL);
 PERFORM public.fin_e3_reconcile_candidate('entry',e,NULL,b,'receber',60,d,h2,NULL);
 IF (SELECT value_paid FROM public.financial_entries WHERE id=e)<>100 OR (SELECT is_conciliated FROM public.financial_entries WHERE id=e) THEN RAISE EXCEPTION 'mixed account must remain under review'; END IF;
 SELECT current_balance INTO before_balance FROM public.financial_accounts WHERE id=b;
 SELECT count(*) INTO before_count FROM public.financial_movements;
 BEGIN PERFORM public.fin_e3_import_new_candidate(b,'receber',40,d,h,'Collision',NULL,NULL,NULL,'fixture.csv','csv'); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'import already observed on movement' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_e3_reconcile_candidate('movement',NULL,m,b,'receber',40,d,h,NULL); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'reconciliation replay conflict' THEN RAISE; END IF; END;
 BEGIN UPDATE public.financial_movements SET import_hash=h,import_source='extrato_arquivo',imported_at=now() WHERE entry_id=e AND account_id=b; RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN unique_violation THEN NULL; END;
 IF (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>before_balance OR (SELECT count(*) FROM public.financial_movements)<>before_count THEN RAISE EXCEPTION 'cross-account collision changed facts'; END IF;
 RAISE NOTICE 'PASS isolated metadata, cross-account hash collision and mixed-account review';
END $$;

DO $batchtest$
DECLARE b uuid:='00000000-0000-0000-0000-000000000012'; d date:='2026-11-30'; e uuid; m uuid;
 rows jsonb; result jsonb; ne int; nm int; balance numeric;
BEGIN
 IF (public.fin_e3_statement_writer_status_v1()->>'ready')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'candidate must not report readiness'; END IF;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) r(role_name) WHERE has_function_privilege(role_name,'public.fin_e3_import_statement_batch_v1(uuid,text,text,jsonb)','EXECUTE') OR has_function_privilege(role_name,'public.fin_e3_statement_writer_status_v1()','EXECUTE')) THEN RAISE EXCEPTION 'batch API grant leak'; END IF;
 SELECT count(*) INTO ne FROM public.financial_entries; SELECT count(*) INTO nm FROM public.financial_movements; SELECT current_balance INTO balance FROM public.financial_accounts WHERE id=b;
 rows:=jsonb_build_array(jsonb_build_object('mode','new','type','receber','value','21.00','movement_date',d,'hash',repeat('31',32),'description','Batch first'),jsonb_build_object('mode','new','type','pagar','value','13.37','movement_date',d,'hash',repeat('32',32),'description','Batch failure'));
 BEGIN PERFORM public.fin_e3_import_statement_batch_v1(b,'fixture.csv','csv',rows); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'injected movement failure' THEN RAISE; END IF; END;
 IF (SELECT count(*) FROM public.financial_entries)<>ne OR (SELECT count(*) FROM public.financial_movements)<>nm OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>balance THEN RAISE EXCEPTION 'batch rollback failed'; END IF;
 rows:=jsonb_set(rows,'{1,value}','"10.00"');
 result:=public.fin_e3_import_statement_batch_v1(b,'fixture.csv','csv',rows);
 IF result->>'contract'<>'fin-e3-statement-v1' OR (result->>'count')::int<>2 OR jsonb_array_length(result->'rows')<>2 OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>balance+11 OR (SELECT count(*) FROM public.financial_entries)<>ne+2 OR (SELECT count(*) FROM public.financial_movements)<>nm+2 THEN RAISE EXCEPTION 'batch readback failed'; END IF;
 result:=public.fin_e3_import_statement_batch_v1(b,'fixture.csv','csv',rows);
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(result->'rows') x WHERE (x->>'replayed')::boolean IS DISTINCT FROM true) OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>balance+11 THEN RAISE EXCEPTION 'batch replay failed'; END IF;
 BEGIN PERFORM public.fin_e3_import_statement_batch_v1(b,'fixture.csv','csv',jsonb_build_array(rows->0,rows->0)); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'duplicate statement hash' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_e3_import_statement_batch_v1(b,'fixture.csv','csv',jsonb_build_array((rows->0)||jsonb_build_object('order_id',gen_random_uuid()))); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid statement row' THEN RAISE; END IF; END;
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id) VALUES('receber','Mixed modes',100,d,b) RETURNING id INTO e;
 INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date) VALUES(e,b,40,d) RETURNING id INTO m;
 rows:=jsonb_build_array(jsonb_build_object('mode','entry','type','receber','value',60,'movement_date',d,'hash',repeat('33',32),'entry_id',e),jsonb_build_object('mode','movement','type','receber','value',40,'movement_date',d,'hash',repeat('34',32),'movement_id',m));
 BEGIN PERFORM public.fin_e3_import_statement_batch_v1(b,'fixture.csv','csv',rows); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'duplicate or missing statement target' THEN RAISE; END IF; END;
 IF (SELECT value_paid FROM public.financial_entries WHERE id=e)<>40 THEN RAISE EXCEPTION 'duplicate target changed facts'; END IF;
 RAISE NOTICE 'PASS E3 batch atomic rollback, replay, duplicate target and private readiness';
END $batchtest$;

-- Disposable identity fixture, never install in the official Core.
CREATE TABLE auth.users(id uuid PRIMARY KEY,is_anonymous boolean NOT NULL);
CREATE TABLE public.app_users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),auth_user_id uuid,role text,access_model text,is_active boolean NOT NULL);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('fin_fixture.actor',true),'')::uuid$$;
\ir ../../docs/architecture/proposals/FIN_E3_STATEMENT_AUTH_IDENTITY_CANDIDATE_NAO_APLICAR.sql
DO $identitytest$
DECLARE b uuid:='00000000-0000-0000-0000-000000000012'; d date:='2026-11-30';
 admin uuid:=gen_random_uuid(); operator_id uuid:=gen_random_uuid(); anon_id uuid:=gen_random_uuid(); scoped_id uuid:=gen_random_uuid();
 h text; h2 text; rows jsonb; result jsonb; balance numeric; ne int; nm int;
BEGIN
 INSERT INTO auth.users VALUES(admin,false),(operator_id,false),(anon_id,true),(scoped_id,false);
 INSERT INTO public.app_users(auth_user_id,role,access_model,is_active) VALUES(admin,'Administrador','legacy',true),(operator_id,'PRODUÇÃO','legacy',true),(anon_id,'Administrador','legacy',true),(scoped_id,'Administrador','scoped',true);
 h:=public.fin_e3_statement_hash_candidate(b,d,21,'receber','Crédito confirmado',NULL);
 IF h<>'0d0dab072313e74e47199524949c1694cfbb421e7921ccd09e532875bbeeb1cd' THEN RAISE EXCEPTION 'historical hash mismatch'; END IF;
 IF h<>public.fin_e3_statement_hash_candidate(b,d,21.00,'receber',' CRÉDITO confirmado! ',NULL) THEN RAISE EXCEPTION 'normalized identity mismatch'; END IF;
 h2:=public.fin_e3_statement_hash_candidate(b,d,21,'receber','Crédito confirmado','FITID-1');
 IF h2=h OR h2=public.fin_e3_statement_hash_candidate(b,d,22,'receber','Crédito confirmado','FITID-1') THEN RAISE EXCEPTION 'FITID identity collision'; END IF;
 -- Use a separate date from the earlier batch fixture: same-value nearby facts now require review.
 d:=d+30;
 h:=public.fin_e3_statement_hash_candidate(b,d,21,'receber','Crédito confirmado',NULL);
 rows:=jsonb_build_array(jsonb_build_object('mode','new','type','receber','value','21.00','movement_date',d,'hash',h,'description','Crédito confirmado'));
 SELECT current_balance INTO balance FROM public.financial_accounts WHERE id=b;
 SELECT count(*) INTO ne FROM public.financial_entries;SELECT count(*) INTO nm FROM public.financial_movements;
 PERFORM set_config('fin_fixture.actor','',true);
 BEGIN PERFORM public.fin_e3_statement_authorized_batch_candidate(b,'fixture.csv','csv',rows);RAISE EXCEPTION 'unexpected success';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'statement administrator required' THEN RAISE;END IF;END;
 PERFORM set_config('fin_fixture.actor',operator_id::text,true);
 IF public.fin_e3_statement_admin_candidate() THEN RAISE EXCEPTION 'operator accepted'; END IF;
 PERFORM set_config('fin_fixture.actor',anon_id::text,true);
 IF public.fin_e3_statement_admin_candidate() THEN RAISE EXCEPTION 'anonymous user accepted'; END IF;
 PERFORM set_config('fin_fixture.actor',scoped_id::text,true);
 IF public.fin_e3_statement_admin_candidate() THEN RAISE EXCEPTION 'scoped profile accepted'; END IF;
 PERFORM set_config('fin_fixture.actor',admin::text,true);
 IF NOT public.fin_e3_statement_admin_candidate() THEN RAISE EXCEPTION 'admin rejected'; END IF;
 INSERT INTO public.app_users(auth_user_id,role,access_model,is_active) VALUES(admin,'Administrador','legacy',true);
 IF public.fin_e3_statement_admin_candidate() THEN RAISE EXCEPTION 'ambiguous identity accepted'; END IF;
 DELETE FROM public.app_users WHERE id=(SELECT id FROM public.app_users WHERE auth_user_id=admin ORDER BY id LIMIT 1);
 UPDATE public.app_users SET is_active=false WHERE auth_user_id=admin;
 IF public.fin_e3_statement_admin_candidate() THEN RAISE EXCEPTION 'inactive admin accepted'; END IF;
 UPDATE public.app_users SET is_active=true WHERE auth_user_id=admin;
 BEGIN PERFORM public.fin_e3_statement_authorized_batch_candidate(b,'fixture.csv','csv',jsonb_build_array((rows->0)||jsonb_build_object('hash',repeat('71',32))));RAISE EXCEPTION 'unexpected success';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'statement identity mismatch' THEN RAISE;END IF;END;
 IF (SELECT count(*) FROM public.financial_entries)<>ne OR (SELECT count(*) FROM public.financial_movements)<>nm OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>balance THEN RAISE EXCEPTION 'rejected identity changed facts'; END IF;
 result:=public.fin_e3_statement_authorized_batch_candidate(b,'fixture.csv','csv',rows);
 IF (result->>'count')::int<>1 OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>balance+21 THEN RAISE EXCEPTION 'authorized fixture result mismatch'; END IF;
 result:=public.fin_e3_statement_authorized_batch_candidate(b,'fixture.csv','csv',rows);
 IF (result->'rows'->0->>'replayed')::boolean IS DISTINCT FROM true OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>balance+21 THEN RAISE EXCEPTION 'canonical replay mismatch'; END IF;
 h2:=public.fin_e3_statement_hash_candidate(b,d,21,'receber','Outra descrição','FITID-2');
 BEGIN PERFORM public.fin_e3_statement_authorized_batch_candidate(b,'fixture.ofx','ofx',jsonb_build_array((rows->0)||jsonb_build_object('description','Outra descrição','external_id','FITID-2','hash',h2)));RAISE EXCEPTION 'unexpected success';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'statement possible existing fact requires review' THEN RAISE;END IF;END;
 BEGIN PERFORM public.fin_e3_statement_authorized_batch_candidate(b,'fixture.csv','csv',jsonb_build_array(rows->0,(rows->0)||jsonb_build_object('description','Outra descrição','external_id','FITID-2','hash',h2)));RAISE EXCEPTION 'unexpected success';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'statement possible repeated batch fact requires review' THEN RAISE;END IF;END;
 IF (SELECT count(*) FROM public.financial_entries)<>ne+1 OR (SELECT count(*) FROM public.financial_movements)<>nm+1 OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>balance+21 THEN RAISE EXCEPTION 'cross-format rejection changed facts'; END IF;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) r(role_name) WHERE has_function_privilege(role_name,'public.fin_e3_statement_authorized_batch_candidate(uuid,text,text,jsonb)','EXECUTE') OR has_function_privilege(role_name,'public.fin_e3_statement_admin_candidate()','EXECUTE') OR has_function_privilege(role_name,'public.fin_e3_statement_hash_candidate(uuid,date,numeric,text,text,text)','EXECUTE')) THEN RAISE EXCEPTION 'candidate ACL leaked'; END IF;
 PERFORM set_config('fin_fixture.actor','',true);
 RAISE NOTICE 'PASS E3 identity fixture: canonical legacy hash, reject invalid identity, admin fixture, replay and no API grants';
END $identitytest$;

-- Fixture tables for pilot exclusion rules only. Real Core links are not modified.
CREATE TABLE public.production_closing_financial_entries(financial_entry_id uuid NOT NULL);
CREATE TABLE public.financial_order_links(financial_entry_id uuid NOT NULL);
\ir ../../docs/architecture/proposals/FIN_E3_PROTECTED_PILOT_CANDIDATE_NAO_APLICAR.sql
DO $pilot_test$
DECLARE b uuid:='00000000-0000-0000-0000-000000000012'; d date:='2027-04-01'; actor uuid; other uuid:=gen_random_uuid();
 e uuid; m uuid; h text; rows jsonb; result jsonb; balance numeric; nm bigint;
BEGIN
 SELECT auth_user_id INTO STRICT actor FROM public.app_users WHERE role='Administrador' AND access_model='legacy' AND is_active AND auth_user_id IN (SELECT id FROM auth.users WHERE NOT is_anonymous);
 INSERT INTO auth.users VALUES(other,false);
 INSERT INTO public.app_users(auth_user_id,role,access_model,is_active) VALUES(other,'Administrador','legacy',true);
 INSERT INTO public.financial_entries(type,description,value,due_date,account_id) VALUES('receber','Pilot existing fact',71.21,d,b) RETURNING id INTO e;
 INSERT INTO public.financial_movements(entry_id,account_id,value,movement_date) VALUES(e,b,71.21,d) RETURNING id INTO m;
 UPDATE public.financial_entries SET payment_date=d WHERE id=e;
 h:=public.fin_e3_statement_hash_candidate(b,d,71.21,'receber','Pilot existing fact',NULL);
 rows:=jsonb_build_array(jsonb_build_object('mode','movement','type','receber','value','71.21','movement_date',d,'hash',h,'description','Pilot existing fact','movement_id',m));
 SELECT current_balance INTO balance FROM public.financial_accounts WHERE id=b;
 SELECT count(*) INTO nm FROM public.financial_movements;
 PERFORM set_config('fin_fixture.actor',actor::text,true);
 BEGIN PERFORM fin_e3_pilot_private.attach_approved_evidence_candidate(b,'fixture.csv','csv',rows);RAISE EXCEPTION 'unexpected success';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected pilot authorization required' THEN RAISE;END IF;END;
 INSERT INTO fin_e3_pilot_private.authorizations VALUES(actor,b,m,h,'fixture-only',now()+interval '1 hour',true);
 PERFORM set_config('fin_fixture.actor',other::text,true);
 BEGIN PERFORM fin_e3_pilot_private.attach_approved_evidence_candidate(b,'fixture.csv','csv',rows);RAISE EXCEPTION 'unexpected success';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected pilot authorization required' THEN RAISE;END IF;END;
 PERFORM set_config('fin_fixture.actor',actor::text,true);
 UPDATE fin_e3_pilot_private.authorizations SET expires_at=now()-interval '1 second';
 BEGIN PERFORM fin_e3_pilot_private.attach_approved_evidence_candidate(b,'fixture.csv','csv',rows);RAISE EXCEPTION 'unexpected success';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected pilot authorization required' THEN RAISE;END IF;END;
 UPDATE fin_e3_pilot_private.authorizations SET expires_at=now()+interval '1 hour';
 INSERT INTO public.production_closing_financial_entries VALUES(e);
 BEGIN PERFORM fin_e3_pilot_private.attach_approved_evidence_candidate(b,'fixture.csv','csv',rows);RAISE EXCEPTION 'unexpected success';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'pilot movement outside safe recorte' THEN RAISE;END IF;END;
 DELETE FROM public.production_closing_financial_entries WHERE financial_entry_id=e;
 BEGIN PERFORM fin_e3_pilot_private.attach_approved_evidence_candidate(b,'fixture.csv','csv',jsonb_build_array((rows->0)||jsonb_build_object('mode','new')));RAISE EXCEPTION 'unexpected success';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'pilot expects one existing movement' THEN RAISE;END IF;END;
 result:=fin_e3_pilot_private.attach_approved_evidence_candidate(b,'fixture.csv','csv',rows);
 IF (result->>'count')::int<>1 OR (SELECT current_balance FROM public.financial_accounts WHERE id=b)<>balance OR (SELECT count(*) FROM public.financial_movements)<>nm THEN RAISE EXCEPTION 'pilot cash changed';END IF;
 result:=fin_e3_pilot_private.attach_approved_evidence_candidate(b,'fixture.csv','csv',rows);
 IF (result->'rows'->0->>'replayed')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'pilot replay failed';END IF;
 IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) r(role_name) WHERE has_schema_privilege(role_name,'fin_e3_pilot_private','USAGE') OR has_table_privilege(role_name,'fin_e3_pilot_private.authorizations','INSERT') OR has_function_privilege(role_name,'fin_e3_pilot_private.attach_approved_evidence_candidate(uuid,text,text,jsonb)','EXECUTE')) THEN RAISE EXCEPTION 'pilot ACL leak';END IF;
 -- Remove synthetic second admin to keep the separate concurrency fixture unambiguous.
 DELETE FROM public.app_users WHERE auth_user_id=other;
 DELETE FROM auth.users WHERE id=other;
 PERFORM set_config('fin_fixture.actor','',true);
 RAISE NOTICE 'PASS protected identity, expired authority, linked production rejection, unchanged cash and replay';
END $pilot_test$;

ALTER TABLE public.financial_entries ADD COLUMN imported_by text;
\ir ../../docs/architecture/proposals/FIN_E3_CARD_PURCHASE_WRITER_NAO_APLICAR.sql
CREATE FUNCTION public.fixture_card_purchase_fail() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.description='Fixture card insert failure' THEN RAISE EXCEPTION 'injected card insert failure'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER fixture_card_purchase_fail BEFORE INSERT ON public.financial_entries FOR EACH ROW EXECUTE FUNCTION public.fixture_card_purchase_fail();
DO $cardtest$
DECLARE card uuid:='00000000-0000-0000-0000-000000000013'; bank uuid:='00000000-0000-0000-0000-000000000012'; d date:='2027-07-01'; actor uuid; cat uuid:=gen_random_uuid();
 rows jsonb; result jsonb; ne bigint; nm bigint; balances jsonb; h1 text; h2 text; h3 text; r jsonb;
BEGIN
 SELECT auth_user_id INTO STRICT actor FROM public.app_users WHERE role='Administrador' AND access_model='legacy' AND is_active AND auth_user_id IN (SELECT id FROM auth.users WHERE NOT is_anonymous);
 INSERT INTO public.financial_categories VALUES(cat,'Fixture expense','pagar',true);
 PERFORM set_config('fin_fixture.actor',actor::text,true);
 h1:=public.fin_e3_statement_hash_candidate(card,d,50,'pagar','Fixture fuel','FITID-1');
 h2:=public.fin_e3_statement_hash_candidate(card,d,50,'pagar','Fixture fuel','FITID-2');
 h3:=public.fin_e3_statement_hash_candidate(card,d,3.63,'pagar','Fixture IOF','FITID-1');
 rows:=jsonb_build_array(
 jsonb_build_object('mode','new','type','pagar','hash',h1,'description','Fixture fuel','external_id','FITID-1','movement_date',d,'value',50,'category_id',cat),
 jsonb_build_object('mode','new','type','pagar','hash',h2,'description','Fixture fuel','external_id','FITID-2','movement_date',d,'value',50,'category_id',cat),
 jsonb_build_object('mode','new','type','pagar','hash',h3,'description','Fixture IOF','external_id','FITID-1','movement_date',d,'value',3.63,'category_id',cat));
 SELECT count(*) INTO ne FROM public.financial_entries;
 SELECT count(*) INTO nm FROM public.financial_movements;
 SELECT jsonb_object_agg(id,current_balance) INTO balances FROM public.financial_accounts;
 BEGIN PERFORM public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',rows); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'protected card authorization required' THEN RAISE; END IF; END;
 INSERT INTO fin_e3_card_private.authorizations VALUES(actor,card,'fixture-only',now()+interval '1 hour',true);
 BEGIN PERFORM public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',jsonb_build_array(rows->0,rows->0)); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'duplicate card hash' THEN RAISE; END IF; END;
 r:=jsonb_build_object('mode','new','type','pagar','hash',public.fin_e3_statement_hash_candidate(card,d,17,'pagar','Fixture card insert failure','FAIL'),'description','Fixture card insert failure','external_id','FAIL','movement_date',d,'value',17,'category_id',cat);
 BEGIN PERFORM public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',rows||jsonb_build_array(r)); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'injected card insert failure' THEN RAISE; END IF; END;
 IF (SELECT count(*) FROM public.financial_entries)<>ne THEN RAISE EXCEPTION 'partial card batch committed'; END IF;
 result:=public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',rows);
 IF (result->>'new_count')::int<>3 OR (SELECT count(*) FROM public.financial_entries WHERE import_hash IN(h1,h2,h3) AND value_paid=0 AND payment_date IS NULL AND NOT is_conciliated AND account_id=card AND category_id=cat)<>3 THEN RAISE EXCEPTION 'card obligations incorrect'; END IF;
 result:=public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',rows);
 IF (result->>'new_count')::int<>0 OR (SELECT count(*) FROM public.financial_entries)<>ne+3 THEN RAISE EXCEPTION 'card replay duplicated'; END IF;
 r:=jsonb_build_object('mode','new','type','pagar','hash',public.fin_e3_statement_hash_candidate(card,d,50,'pagar','Changed label','OTHER'),'description','Changed label','external_id','OTHER','movement_date',d,'value',50,'category_id',cat);
 BEGIN PERFORM public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',jsonb_build_array(r)); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'possible existing card purchase requires review' THEN RAISE; END IF; END;
 BEGIN PERFORM public.fin_e3_import_card_purchases_v1(card,'fixture.ofx',jsonb_build_array((rows->0)||jsonb_build_object('type','receber'))); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid card purchase identity' THEN RAISE; END IF; END;
 IF (SELECT count(*) FROM public.financial_movements)<>nm OR (SELECT jsonb_object_agg(id,current_balance) FROM public.financial_accounts) IS DISTINCT FROM balances THEN RAISE EXCEPTION 'card changed cash'; END IF;
 IF (public.fin_e3_card_writer_status_v1(card)->>'ready')::boolean IS DISTINCT FROM false OR EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) r(role_name) WHERE has_function_privilege(role_name,'public.fin_e3_import_card_purchases_v1(uuid,text,jsonb)','EXECUTE') OR has_schema_privilege(role_name,'fin_e3_card_private','USAGE')) THEN RAISE EXCEPTION 'card access leak'; END IF;
 PERFORM set_config('fin_fixture.actor','',true);
 RAISE NOTICE 'PASS card obligations, duplicate FITID with distinct facts, same-value purchases, rollback, replay and unchanged cash';
END $cardtest$;
