BEGIN;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE SCHEMA fin_e3_card_private;
CREATE TABLE auth.users(id uuid PRIMARY KEY,is_anonymous boolean NOT NULL);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('fixture.uid',true),'')::uuid$$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$SELECT jsonb_build_object('role','authenticated')$$;
CREATE TABLE public.app_users(auth_user_id uuid,role text,access_model text,is_active boolean);
CREATE TABLE public.app_admin_capabilities(id uuid DEFAULT gen_random_uuid(),auth_user_id uuid,capability text,active boolean,revoked_at timestamptz);
CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY,name text,type text,is_active boolean,current_balance numeric,initial_balance numeric,balance_opening_date date,updated_at timestamptz);
CREATE TABLE public.financial_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),type text,description text,value numeric,value_paid numeric NOT NULL DEFAULT 0,due_date date,payment_date date,original_due_date date,account_id uuid,category_id uuid,contact_id uuid,order_id uuid,purchase_order_id uuid,external_freight_purchase_order_id uuid,value_supplier_credit numeric NOT NULL DEFAULT 0,notes text,lifecycle_status text DEFAULT 'active',is_conciliated boolean DEFAULT false,conciliated_at timestamptz,updated_at timestamptz,import_source text,import_file_name text,import_file_type text,imported_at timestamptz,imported_by text,import_hash text,import_external_id text,import_transaction_date date);
CREATE UNIQUE INDEX ON financial_entries(import_hash) WHERE import_hash IS NOT NULL;
CREATE UNIQUE INDEX ON financial_entries(account_id,import_source,import_external_id) WHERE import_external_id IS NOT NULL;
CREATE TABLE public.financial_movements(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),entry_id uuid REFERENCES financial_entries,account_id uuid,value numeric,movement_date date,notes text);
CREATE TABLE public.financial_categories(id uuid PRIMARY KEY,name text,type text,is_active boolean);
CREATE TABLE public.production_closing_financial_entries(financial_entry_id uuid);
CREATE TABLE public.financial_order_links(financial_entry_id uuid);
CREATE TABLE public.production_salary_card_allocations(source_entry_id uuid,target_entry_id uuid,reversed_at timestamptz);
-- Exact trigger and authority/hash helper bodies observed in Core, reproduced only in disposable DB.
CREATE OR REPLACE FUNCTION public.update_account_balance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.financial_accounts
    SET current_balance = current_balance + (
      CASE WHEN (SELECT type FROM public.financial_entries WHERE id=NEW.entry_id)='receber'
           THEN NEW.value ELSE -NEW.value END
    ), updated_at=now()
    WHERE id=NEW.account_id AND
      (balance_opening_date IS NULL OR NEW.movement_date IS NULL OR NEW.movement_date >= balance_opening_date);
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.financial_accounts
    SET current_balance = current_balance - (
      CASE WHEN (SELECT type FROM public.financial_entries WHERE id=OLD.entry_id)='receber'
           THEN OLD.value ELSE -OLD.value END
    ), updated_at=now()
    WHERE id=OLD.account_id AND
      (balance_opening_date IS NULL OR OLD.movement_date IS NULL OR OLD.movement_date >= balance_opening_date);
  END IF;
  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.update_entry_value_paid()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
    UPDATE public.financial_entries 
    SET value_paid = COALESCE((
      SELECT SUM(value) FROM public.financial_movements WHERE entry_id = NEW.entry_id
    ), 0),
    updated_at = now()
    WHERE id = NEW.entry_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.financial_entries 
    SET value_paid = COALESCE((
      SELECT SUM(value) FROM public.financial_movements WHERE entry_id = OLD.entry_id
    ), 0),
    updated_at = now()
    WHERE id = OLD.entry_id;
  END IF;
  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.session_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 SELECT auth.uid() IS NOT NULL AND coalesce(auth.jwt()->>'role','')='authenticated'
 AND EXISTS(SELECT 1 FROM auth.users u WHERE u.id=auth.uid() AND u.is_anonymous IS FALSE)
 AND (SELECT count(*) FROM public.app_users a WHERE a.auth_user_id=auth.uid() AND a.is_active)=1
 AND EXISTS(SELECT 1 FROM public.app_users a WHERE a.auth_user_id=auth.uid() AND a.is_active AND a.role='Administrador' AND a.access_model='legacy');
$function$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.owner_capability_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 SELECT c.id FROM public.app_admin_capabilities c
 WHERE fin_e3_card_private.session_admin() IS TRUE AND c.auth_user_id=auth.uid()
 AND c.capability='finance_g3_owner' AND c.active AND c.revoked_at IS NULL;
$function$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.lock_owner_capability()
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE k uuid;
BEGIN
 IF fin_e3_card_private.session_admin() IS DISTINCT FROM true THEN RETURN NULL; END IF;
 SELECT c.id INTO k FROM public.app_admin_capabilities c WHERE c.auth_user_id=auth.uid()
 AND c.capability='finance_g3_owner' AND c.active AND c.revoked_at IS NULL FOR SHARE;
 RETURN k;
END $function$;
CREATE OR REPLACE FUNCTION fin_e3_card_private.statement_hash(p_account uuid, p_date date, p_value numeric, p_type text, p_description text, p_external text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE label text; key text; normalized text;
BEGIN
 IF p_account IS NULL OR p_date IS NULL OR p_date NOT BETWEEN date '0001-01-01' AND date '9999-12-31'
 OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value<>round(p_value,2) OR p_value*100>9007199254740991
 OR p_type IS NULL OR p_type NOT IN ('pagar','receber') OR p_description IS NULL OR btrim(p_description)='' THEN RAISE EXCEPTION 'invalid canonical statement identity'; END IF;
 normalized:=btrim(regexp_replace(regexp_replace(normalize(lower(p_description),NFD),U&'[\0300-\036F]','','g') COLLATE "C",'[^a-z0-9]+',' ','g'));
 label:=CASE WHEN p_type='receber' THEN 'entrada' ELSE 'saida' END;
 key:=p_account::text||'|'||CASE WHEN coalesce(p_external,'')<>'' THEN 'ofx|'||p_external||'|' ELSE '' END||to_char(p_date,'YYYY-MM-DD')||'|'||to_char(p_value,'FM9999999999999990.00')||'|'||label||'|'||normalized;
 RETURN encode(sha256(convert_to(key,'UTF8')),'hex');
END $function$;
CREATE TRIGGER update_balance_on_movement AFTER INSERT OR DELETE ON financial_movements FOR EACH ROW EXECUTE FUNCTION public.update_account_balance();
CREATE TRIGGER update_value_paid_on_movement AFTER INSERT OR UPDATE OR DELETE ON financial_movements FOR EACH ROW EXECUTE FUNCTION public.update_entry_value_paid();
\ir ../../drizzle/migrations/0060_fin_op03_bank_statement_import.sql
DO $test$
DECLARE b uuid:='00000000-0000-0000-0000-000000000012'; c uuid:='00000000-0000-0000-0000-000000000013'; actor uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); d date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date-2; e uuid; m uuid; h text; rows jsonb; result jsonb; before_entries int; before_movements int; balance numeric;
BEGIN
 INSERT INTO auth.users VALUES(actor,false),(other,false);
 INSERT INTO app_users VALUES(actor,'Administrador','legacy',true),(other,'Administrador','legacy',true);
 INSERT INTO app_admin_capabilities(auth_user_id,capability,active) VALUES(actor,'finance_g3_owner',true);
 INSERT INTO financial_accounts VALUES(b,'Banco','banco',true,100,100,d-5,now()),(c,'Cartão','cartao',true,0,0,NULL,now());
 IF has_function_privilege('anon','public.fin_e3_import_statement_batch_v1(uuid,text,text,jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.fin_e3_bank_statement_batch_internal(uuid,text,text,jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.fin_e3_import_new_candidate(uuid,text,numeric,date,text,text,uuid,uuid,text,text,text)','EXECUTE') THEN RAISE EXCEPTION 'ACL leak'; END IF;
 h:=fin_e3_card_private.statement_hash(b,d,21.50,'receber','Crédito confirmado','FITID-1');
 rows:=jsonb_build_array(jsonb_build_object('mode','new','type','receber','value','21.50','movement_date',d,'hash',h,'description','Crédito confirmado','external_id','FITID-1'));
 PERFORM set_config('fixture.uid',other::text,true);
 IF (public.fin_e3_statement_writer_status_v1()->>'ready')::boolean THEN RAISE EXCEPTION 'other admin ready'; END IF;
 BEGIN PERFORM public.fin_e3_import_statement_batch_v1(b,'fixture.ofx','ofx',rows); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('fixture.uid',actor::text,true);
 IF NOT (public.fin_e3_statement_writer_status_v1()->>'ready')::boolean THEN RAISE EXCEPTION 'owner unavailable'; END IF;
 result:=public.fin_e3_import_statement_batch_v1(b,'fixture.ofx','ofx',rows);
 e:=(result->'rows'->0->>'entry_id')::uuid;m:=(result->'rows'->0->>'movement_id')::uuid;
 IF (SELECT current_balance FROM financial_accounts WHERE id=b)<>121.50 OR NOT EXISTS(SELECT 1 FROM financial_entries WHERE id=e AND value_paid=21.50 AND is_conciliated AND imported_by=actor::text) OR NOT EXISTS(SELECT 1 FROM financial_movements WHERE id=m AND import_hash=h AND import_file_name='fixture.ofx' AND imported_by=actor::text) THEN RAISE EXCEPTION 'new import mismatch'; END IF;
 result:=public.fin_e3_import_statement_batch_v1(b,'fixture.ofx','ofx',rows);
 IF NOT (result->'rows'->0->>'replayed')::boolean OR (SELECT count(*) FROM financial_movements)<>1 THEN RAISE EXCEPTION 'replay duplicated'; END IF;
 -- Different statement identity on same fact must not create another movement.
 BEGIN PERFORM public.fin_e3_import_statement_batch_v1(b,'fixture.ofx','ofx',jsonb_build_array((rows->0)||jsonb_build_object('external_id','FITID-2','hash',fin_e3_card_private.statement_hash(b,d,21.50,'receber','Crédito confirmado','FITID-2')))); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'statement possible existing fact requires review' THEN RAISE; END IF; END;
 -- Attach evidence to already reconciled simple legacy movement, without cash change.
 INSERT INTO financial_entries(type,description,value,due_date,account_id,is_conciliated,conciliated_at) VALUES('pagar','Tarifa legada',7.25,d,b,true,now()) RETURNING id INTO e;
 INSERT INTO financial_movements(entry_id,account_id,value,movement_date) VALUES(e,b,7.25,d) RETURNING id INTO m;
 balance:=(SELECT current_balance FROM financial_accounts WHERE id=b);
 h:=fin_e3_card_private.statement_hash(b,d,7.25,'pagar','Tarifa legada','FITID-3');
 rows:=jsonb_build_array(jsonb_build_object('mode','movement','type','pagar','value','7.25','movement_date',d,'hash',h,'description','Tarifa legada','external_id','FITID-3','movement_id',m));
 result:=public.fin_e3_import_statement_batch_v1(b,'fixture.ofx','ofx',rows);
 IF (SELECT current_balance FROM financial_accounts WHERE id=b)<>balance OR (SELECT count(*) FROM financial_movements)<>2 OR NOT EXISTS(SELECT 1 FROM financial_movements WHERE id=m AND import_hash=h) THEN RAISE EXCEPTION 'attach changed cash'; END IF;
 -- Apply a bank payment to an ordinary unpaid obligation.
 INSERT INTO financial_entries(type,description,value,due_date,account_id) VALUES('pagar','Obrigação simples',9.90,d,b) RETURNING id INTO e;
 h:=fin_e3_card_private.statement_hash(b,d,9.90,'pagar','Obrigação simples','FITID-4');
 rows:=jsonb_build_array(jsonb_build_object('mode','entry','type','pagar','value','9.90','movement_date',d,'hash',h,'description','Obrigação simples','external_id','FITID-4','entry_id',e));
 result:=public.fin_e3_import_statement_batch_v1(b,'fixture.ofx','ofx',rows);
 IF (SELECT current_balance FROM financial_accounts WHERE id=b)<>balance-9.90 OR NOT EXISTS(SELECT 1 FROM financial_entries WHERE id=e AND value_paid=9.90 AND is_conciliated) THEN RAISE EXCEPTION 'ordinary payment mismatch'; END IF;
 INSERT INTO financial_entries(type,description,value,due_date,account_id,value_supplier_credit,purchase_order_id) VALUES('pagar','Compra protegida',15,d,b,5,gen_random_uuid()) RETURNING id INTO e;
 rows:=jsonb_build_array(jsonb_build_object('mode','entry','type','pagar','value','10.00','movement_date',d,'hash',fin_e3_card_private.statement_hash(b,d,10,'pagar','Compra protegida','FITID-5'),'description','Compra protegida','external_id','FITID-5','entry_id',e));
 BEGIN PERFORM public.fin_e3_import_statement_batch_v1(b,'fixture.ofx','ofx',rows); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'incompatible reconciliation entry' THEN RAISE; END IF; END;
 SELECT count(*) INTO before_entries FROM financial_entries;SELECT count(*) INTO before_movements FROM financial_movements;balance:=(SELECT current_balance FROM financial_accounts WHERE id=b);
 -- Opening boundary; no silently ignored pre-opening movement.
 rows:=jsonb_build_array(jsonb_build_object('mode','new','type','receber','value','30.00','movement_date',d-6,'hash',fin_e3_card_private.statement_hash(b,d-6,30,'receber','Antes da abertura',NULL),'description','Antes da abertura'));
 BEGIN PERFORM public.fin_e3_import_statement_batch_v1(b,'fixture.csv','csv',rows); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Confira data do extrato:%' THEN RAISE; END IF; END;
 -- Entire batch rolls back if one selected row has invalid category.
 rows:=jsonb_build_array(jsonb_build_object('mode','new','type','receber','value','32.00','movement_date',d,'hash',fin_e3_card_private.statement_hash(b,d,32,'receber','Crédito A',NULL),'description','Crédito A'),jsonb_build_object('mode','new','type','pagar','value','33.00','movement_date',d,'hash',fin_e3_card_private.statement_hash(b,d,33,'pagar','Débito B',NULL),'description','Débito B','category_id',gen_random_uuid()));
 BEGIN PERFORM public.fin_e3_import_statement_batch_v1(b,'fixture.csv','csv',rows); RAISE EXCEPTION 'unexpected success'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid statement category' THEN RAISE; END IF; END;
 IF (SELECT count(*) FROM financial_entries)<>before_entries OR (SELECT count(*) FROM financial_movements)<>before_movements OR (SELECT current_balance FROM financial_accounts WHERE id=b)<>balance THEN RAISE EXCEPTION 'rejection changed facts'; END IF;
END $test$;
ROLLBACK;
